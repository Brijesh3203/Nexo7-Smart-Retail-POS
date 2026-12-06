import { offlineDb } from '../db/dexie';
import { api, ApiError } from './api';
import {
  Category,
  Customer,
  PendingOfflineTransaction,
  Product,
  SyncConflictRecord,
  Transaction,
} from '../types';
import { useNetworkStore } from '../store/networkStore';
import { useAuthStore } from '../store/authStore';

interface SyncResultItem {
  localTransactionId: string;
  idempotencyKey: string;
  status: 'SYNCED' | 'DUPLICATE_SKIPPED' | 'CONFLICT_FLAGGED' | 'FAILED';
  serverTransactionId?: string;
  receiptNumber?: string;
  error?: string;
}

export async function refreshSyncCounts(): Promise<void> {
  const all = await offlineDb.pendingTransactions.toArray();
  const pending = all.filter((t) => t.syncStatus === 'PENDING').length;
  const failed = all.filter((t) => t.syncStatus === 'FAILED').length;

  let conflictCount = useNetworkStore.getState().conflictCount;
  const user = useAuthStore.getState().user;
  if (navigator.onLine && user && (user.role === 'ADMIN' || user.role === 'MANAGER')) {
    try {
      const conflicts = await api.get<SyncConflictRecord[]>('/sync/conflicts');
      conflictCount = conflicts.filter((c) => c.status === 'PENDING_REVIEW').length;
    } catch {
      // ignore if offline
    }
  }
  useNetworkStore.getState().setCounts(pending, failed, conflictCount);
}

export async function cacheCatalogAndCustomers(): Promise<{
  products: Product[];
  categories: Category[];
  customers: Customer[];
}> {
  try {
    const [products, categories, customers] = await Promise.all([
      api.get<Product[]>('/products'),
      api.get<Category[]>('/categories'),
      api.get<Customer[]>('/customers'),
    ]);

    await offlineDb.transaction(
      'rw',
      offlineDb.products,
      offlineDb.categories,
      offlineDb.customers,
      offlineDb.appMeta,
      async () => {
        await offlineDb.products.clear();
        await offlineDb.products.bulkPut(products);
        await offlineDb.categories.clear();
        await offlineDb.categories.bulkPut(categories);
        await offlineDb.customers.clear();
        await offlineDb.customers.bulkPut(customers);
        await offlineDb.appMeta.put({ key: 'lastCatalogSync', value: new Date().toISOString() });
      }
    );

    return { products, categories, customers };
  } catch {
    const [products, categories, customers] = await Promise.all([
      offlineDb.products.toArray(),
      offlineDb.categories.toArray(),
      offlineDb.customers.toArray(),
    ]);
    return { products, categories, customers };
  }
}

export async function enqueueOfflineSale(
  tx: PendingOfflineTransaction
): Promise<Transaction> {
  await offlineDb.pendingTransactions.put(tx);

  // Optimistically update local IndexedDB stock for offline visibility
  for (const item of tx.items) {
    const prod = await offlineDb.products.get(item.productId);
    if (prod) {
      await offlineDb.products.update(item.productId, {
        currentStock: prod.currentStock - item.quantity,
      });
    }
  }

  const localReceiptTx: Transaction = {
    id: tx.localTransactionId,
    receiptNumber: tx.receiptNumber,
    idempotencyKey: tx.idempotencyKey,
    localTransactionId: tx.localTransactionId,
    cashierId: tx.cashierId,
    cashier: { id: tx.cashierId, name: tx.cashierName, employeeCode: 'OFFLINE' },
    customerId: tx.customerId,
    customer: tx.customerName ? { id: tx.customerId || '', name: tx.customerName, phone: '' } : null,
    subtotal: tx.subtotal,
    discountAmount: tx.discountAmount,
    cartDiscountType: tx.cartDiscountType,
    cartDiscountValue: tx.cartDiscountValue,
    taxAmount: tx.taxAmount,
    totalAmount: tx.totalAmount,
    paymentMethod: tx.paymentMethod,
    amountReceived: tx.amountReceived,
    changeGiven: tx.changeGiven,
    status: 'COMPLETED',
    isOfflineSynced: false,
    hasStockConflict: false,
    notes: tx.notes || 'Queued offline in IndexedDB',
    createdAt: tx.createdAt,
    items: tx.items.map((i) => ({
      productId: i.productId,
      productName: i.productName,
      sku: i.sku,
      quantity: i.quantity,
      unitPrice: i.unitPrice,
      discountAmount: i.discountAmount,
      taxPercent: i.taxPercent,
      taxAmount: 0,
      lineTotal: Number((i.unitPrice * i.quantity - i.discountAmount).toFixed(2)),
    })),
  };

  await offlineDb.cachedTransactions.put(localReceiptTx);
  await refreshSyncCounts();
  return localReceiptTx;
}

export async function syncPendingTransactions(): Promise<{
  synced: number;
  conflicts: number;
  failed: number;
}> {
  const store = useNetworkStore.getState();
  const token = useAuthStore.getState().token;

  if (!navigator.onLine || !token || store.isSyncing) {
    return { synced: 0, conflicts: 0, failed: 0 };
  }

  const queue = await offlineDb.pendingTransactions
    .where('syncStatus')
    .anyOf(['PENDING', 'FAILED'])
    .toArray();

  if (queue.length === 0) {
    await refreshSyncCounts();
    return { synced: 0, conflicts: 0, failed: 0 };
  }

  store.setSyncing(true);
  let synced = 0;
  let conflicts = 0;
  let failed = 0;

  try {
    const response = await api.post<{ results: SyncResultItem[] }>('/sync/transactions', {
      transactions: queue.map((q) => ({
        localTransactionId: q.localTransactionId,
        idempotencyKey: q.idempotencyKey,
        receiptNumber: q.receiptNumber,
        customerId: q.customerId,
        cartDiscountType: q.cartDiscountType,
        cartDiscountValue: q.cartDiscountValue,
        paymentMethod: q.paymentMethod,
        amountReceived: q.amountReceived,
        notes: q.notes,
        createdAt: q.createdAt,
        items: q.items.map((i) => ({
          productId: i.productId,
          quantity: i.quantity,
          discountAmount: i.discountAmount,
        })),
      })),
    });

    for (const r of response.results) {
      if (r.status === 'SYNCED' || r.status === 'DUPLICATE_SKIPPED' || r.status === 'CONFLICT_FLAGGED') {
        await offlineDb.pendingTransactions.update(r.localTransactionId, {
          syncStatus: 'SYNCED',
          lastError: undefined,
        });
        synced += 1;
        if (r.status === 'CONFLICT_FLAGGED') {
          conflicts += 1;
        }
      } else {
        const existing = await offlineDb.pendingTransactions.get(r.localTransactionId);
        await offlineDb.pendingTransactions.update(r.localTransactionId, {
          syncStatus: 'FAILED',
          retryCount: (existing?.retryCount ?? 0) + 1,
          lastError: r.error || 'Sync rejected by server',
        });
        failed += 1;
      }
    }

    await cacheCatalogAndCustomers();
    await refreshSyncCounts();

    const msg =
      conflicts > 0
        ? `Synced ${synced} sale(s) with ${conflicts} stock conflict(s) flagged for Admin review.`
        : `Successfully synced ${synced} offline transaction(s).`;
    store.setSyncResult(msg);
  } catch (err) {
    const message = err instanceof ApiError ? err.message : 'Background sync failed';
    store.setSyncResult(message);
  } finally {
    store.setSyncing(false);
  }

  return { synced, conflicts, failed };
}
