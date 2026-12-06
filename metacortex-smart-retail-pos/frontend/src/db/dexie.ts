import Dexie, { Table } from 'dexie';
import {
  Category,
  Customer,
  Employee,
  HeldSale,
  PendingOfflineTransaction,
  Product,
  StoreSettings,
  Supplier,
  SyncConflictRecord,
  Transaction,
} from '../types';

export interface AppMetaEntry {
  key: string;
  value: string;
}

export interface DemoEmployeeRecord extends Employee {
  pinHash: string;
  recoveryCodeHash?: string;
}

export interface DemoInventoryMovement {
  id: string;
  productId: string;
  employeeId?: string;
  type: string;
  quantityChange: number;
  previousStock: number;
  newStock: number;
  referenceId?: string;
  reason?: string;
  createdAt: string;
}

export interface DemoCustomerPayment {
  id: string;
  customerId: string;
  amount: number;
  paymentMethod: string;
  reference?: string;
  recordedById: string;
  createdAt: string;
}

export interface DemoSupplierPurchase {
  id: string;
  referenceNumber: string;
  supplierId: string;
  recordedById: string;
  totalAmount: number;
  amountPaid: number;
  notes?: string;
  purchaseDate: string;
  items: {
    id: string;
    productId: string;
    quantity: number;
    unitCost: number;
    lineTotal: number;
    product?: { name: string; sku: string };
  }[];
}

export interface DemoSupplierPayment {
  id: string;
  supplierId: string;
  amount: number;
  paymentMethod: string;
  reference?: string;
  recordedById: string;
  createdAt: string;
}

export interface DemoAuditLog {
  id: string;
  employeeId?: string | null;
  action: string;
  entity: string;
  entityId?: string | null;
  details?: string;
  createdAt: string;
}

class Nexo7PosDatabase extends Dexie {
  products!: Table<Product, string>;
  categories!: Table<Category, string>;
  customers!: Table<Customer, string>;
  pendingTransactions!: Table<PendingOfflineTransaction, string>;
  heldSales!: Table<HeldSale, string>;
  cachedTransactions!: Table<Transaction, string>;
  appMeta!: Table<AppMetaEntry, string>;

  // Standalone browser demo tables
  employees!: Table<DemoEmployeeRecord, string>;
  suppliers!: Table<Supplier, string>;
  supplierPurchases!: Table<DemoSupplierPurchase, string>;
  supplierPayments!: Table<DemoSupplierPayment, string>;
  customerPayments!: Table<DemoCustomerPayment, string>;
  inventoryMovements!: Table<DemoInventoryMovement, string>;
  syncConflicts!: Table<SyncConflictRecord, string>;
  auditLogs!: Table<DemoAuditLog, string>;
  storeSettings!: Table<StoreSettings, number>;

  constructor() {
    super('nexo7_pos_offline_db');
    this.version(1).stores({
      products: 'id, sku, barcode, categoryId, name, isActive',
      categories: 'id, name',
      customers: 'id, name, phone, customerType',
      pendingTransactions: 'localTransactionId, idempotencyKey, syncStatus, createdAt',
      heldSales: 'id, createdAt',
      cachedTransactions: 'id, receiptNumber, cashierId, createdAt',
      appMeta: 'key',
    });
    this.version(2).stores({
      products: 'id, sku, barcode, categoryId, name, isActive',
      categories: 'id, name',
      customers: 'id, name, phone, customerType',
      pendingTransactions: 'localTransactionId, idempotencyKey, syncStatus, createdAt',
      heldSales: 'id, createdAt',
      cachedTransactions: 'id, receiptNumber, cashierId, createdAt',
      appMeta: 'key',
      employees: 'id, employeeCode, role, isActive',
      suppliers: 'id, name',
      supplierPurchases: 'id, supplierId, purchaseDate',
      supplierPayments: 'id, supplierId, createdAt',
      customerPayments: 'id, customerId, createdAt',
      inventoryMovements: 'id, productId, createdAt',
      syncConflicts: 'id, status, productId, createdAt',
      auditLogs: 'id, createdAt',
      storeSettings: 'id',
    });
  }
}

export const offlineDb = new Nexo7PosDatabase();
