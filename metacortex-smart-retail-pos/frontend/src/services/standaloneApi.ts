import { offlineDb, DemoEmployeeRecord } from '../db/dexie';
import { ensureDemoSeeded, hashPinBrowser, roundMoney } from './demoSeed';
import { Category, Customer, DiscountType, PaymentMethod, Product, Role, StoreSettings, Supplier, Transaction } from '../types';

export class StandaloneApiError extends Error {
  status: number;
  code: string;
  constructor(message: string, status = 400, code = 'BAD_REQUEST') {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function getCurrentUser(): DemoEmployeeRecord | null {
  try {
    const raw = localStorage.getItem('nexo7-auth');
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed?.state?.user ?? null;
  } catch {
    return null;
  }
}

function requireRole(roles?: Role[]): DemoEmployeeRecord {
  const user = getCurrentUser();
  if (!user) {
    throw new StandaloneApiError('Authentication required.', 401, 'UNAUTHORIZED');
  }
  if (roles && !roles.includes(user.role)) {
    throw new StandaloneApiError(`Access denied. Required role: ${roles.join(' or ')}.`, 403, 'FORBIDDEN');
  }
  return user;
}

async function addAudit(employeeId: string | null, action: string, entity: string, entityId?: string, details?: unknown) {
  await offlineDb.auditLogs.put({
    id: `aud-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    employeeId,
    action,
    entity,
    entityId: entityId ?? null,
    details: details ? (typeof details === 'string' ? details : JSON.stringify(details)) : undefined,
    createdAt: new Date().toISOString(),
  });
}

function calculateTotals(params: {
  items: { product: Product; quantity: number; discountAmount: number }[];
  cartDiscountType?: DiscountType;
  cartDiscountValue?: number;
  taxInclusive?: boolean;
}) {
  const { items, cartDiscountType = 'NONE', cartDiscountValue = 0, taxInclusive = false } = params;
  let subtotal = 0;
  let itemDiscountTotal = 0;
  const pre = items.map((i) => {
    const gross = roundMoney(Number(i.product.sellingPrice) * i.quantity);
    const disc = roundMoney(Math.min(Math.max(0, i.discountAmount || 0), gross));
    const net = roundMoney(gross - disc);
    subtotal = roundMoney(subtotal + gross);
    itemDiscountTotal = roundMoney(itemDiscountTotal + disc);
    return { ...i, gross, disc, net };
  });

  const netAfterItem = roundMoney(subtotal - itemDiscountTotal);
  let cartDisc = 0;
  if (cartDiscountType === 'FIXED') {
    cartDisc = roundMoney(Math.min(Math.max(0, cartDiscountValue), netAfterItem));
  } else if (cartDiscountType === 'PERCENT') {
    cartDisc = roundMoney((netAfterItem * Math.min(Math.max(0, cartDiscountValue), 100)) / 100);
  }

  let taxAmount = 0;
  let totalAmount = 0;
  let estimatedCost = 0;
  let distributed = 0;

  const lineItems = pre.map((p, idx) => {
    let share = 0;
    if (netAfterItem > 0 && cartDisc > 0) {
      if (idx === pre.length - 1) {
        share = roundMoney(cartDisc - distributed);
      } else {
        share = roundMoney((p.net / netAfterItem) * cartDisc);
        distributed = roundMoney(distributed + share);
      }
    }
    const taxable = roundMoney(Math.max(0, p.net - share));
    const rate = Math.max(0, Number(p.product.taxPercent || 0)) / 100;
    const tax = taxInclusive
      ? rate > 0
        ? roundMoney(taxable - taxable / (1 + rate))
        : 0
      : roundMoney(taxable * rate);
    const lineTotal = taxInclusive ? taxable : roundMoney(taxable + tax);
    taxAmount = roundMoney(taxAmount + tax);
    totalAmount = roundMoney(totalAmount + lineTotal);
    estimatedCost = roundMoney(estimatedCost + Number(p.product.purchasePrice) * p.quantity);

    return {
      productId: p.product.id,
      productName: p.product.name,
      sku: p.product.sku,
      quantity: p.quantity,
      unitPrice: Number(p.product.sellingPrice),
      costPrice: Number(p.product.purchasePrice),
      discountAmount: p.disc,
      taxPercent: Number(p.product.taxPercent),
      taxAmount: tax,
      lineTotal,
    };
  });

  return {
    items: lineItems,
    subtotal,
    discountAmount: roundMoney(itemDiscountTotal + cartDisc),
    taxAmount,
    totalAmount,
    estimatedCost,
  };
}

function toCsv(headers: string[], rows: (string | number | null | undefined)[][]): string {
  const esc = (val: string | number | null | undefined) => {
    const s = String(val ?? '');
    return s.includes(',') || s.includes('"') || s.includes('\n') ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [headers.map(esc).join(','), ...rows.map((r) => r.map(esc).join(','))].join('\n');
}

export async function handleStandaloneRequest<T>(
  method: string,
  rawPath: string,
  body?: unknown
): Promise<T> {
  await ensureDemoSeeded(false);

  const [pathname, queryString = ''] = rawPath.split('?');
  const query = new URLSearchParams(queryString);
  const payload = (body || {}) as Record<string, unknown>;

  // 1. AUTH
  if (pathname === '/auth/demo-accounts' && method === 'GET') {
    const emps = (await offlineDb.employees.toArray())
      .filter((e) => e.isActive !== false)
      .map(({ id, employeeCode, name, role }) => ({ id, employeeCode, name, role }));
    const settings = await offlineDb.storeSettings.get(1);
    return {
      demoMode: true,
      storeName: settings?.storeName ?? 'NEXO7 SMART RETAIL STORE',
      brandName: settings?.brandName ?? 'Nexo7 Smart Retail POS',
      employees: emps,
      demoCredentialsGuide: [
        { employeeCode: 'EMP001', role: 'ADMIN', pin: '1234', label: 'Admin (4-digit PIN)' },
        { employeeCode: 'EMP002', role: 'MANAGER', pin: '5678', label: 'Manager (4-digit PIN)' },
        { employeeCode: 'EMP003', role: 'CASHIER', pin: '123456', label: 'Cashier (6-digit PIN)' },
      ],
    } as T;
  }

  if (pathname === '/auth/login' && method === 'POST') {
    const code = String(payload.employeeCode || '').toUpperCase();
    const pin = String(payload.pin || '');
    const emps = await offlineDb.employees.toArray();
    const candidate = emps.find((e) => e.isActive !== false && (!code || e.employeeCode === code));
    if (!candidate) {
      throw new StandaloneApiError('Invalid employee selection or PIN.', 401, 'INVALID_CREDENTIALS');
    }
    const hashed = await hashPinBrowser(pin, candidate.employeeCode);
    if (hashed !== candidate.pinHash) {
      throw new StandaloneApiError('Invalid employee selection or PIN.', 401, 'INVALID_CREDENTIALS');
    }
    await addAudit(candidate.id, 'LOGIN_SUCCESS', 'Employee', candidate.id, { role: candidate.role });
    return {
      token: `standalone-demo-jwt-${candidate.id}`,
      user: {
        id: candidate.id,
        employeeCode: candidate.employeeCode,
        name: candidate.name,
        email: candidate.email,
        role: candidate.role,
      },
    } as T;
  }

  if (pathname === '/auth/forgot-pin' && method === 'POST') {
    const code = String(payload.employeeCode || '').toUpperCase();
    const rec = String(payload.recoveryCode || '');
    const newPin = String(payload.newPin || '');
    const emp = (await offlineDb.employees.toArray()).find((e) => e.employeeCode === code);
    if (!emp || emp.role !== 'ADMIN') {
      throw new StandaloneApiError('PIN recovery is only available for active Administrator accounts.', 403);
    }
    const recHash = await hashPinBrowser(rec, `${emp.employeeCode}-REC`);
    if (recHash !== emp.recoveryCodeHash) {
      throw new StandaloneApiError('Invalid administrator recovery code.', 401);
    }
    const newPinHash = await hashPinBrowser(newPin, emp.employeeCode);
    await offlineDb.employees.update(emp.id, { pinHash: newPinHash });
    await addAudit(emp.id, 'PIN_RESET', 'Employee', emp.id, 'Admin PIN reset via recovery code');
    return { message: 'PIN reset successfully.' } as T;
  }

  if (pathname === '/auth/me' && method === 'GET') {
    const u = requireRole();
    return u as unknown as T;
  }

  // 2. DASHBOARD
  if (pathname === '/dashboard' && method === 'GET') {
    requireRole(['ADMIN']);
    const startDate = query.get('startDate');
    const endDate = query.get('endDate');
    const now = new Date();
    const end = endDate ? new Date(`${endDate}T23:59:59.999Z`) : now;
    const defaultStart = new Date(now);
    defaultStart.setDate(now.getDate() - 29);
    defaultStart.setHours(0, 0, 0, 0);
    const start = startDate ? new Date(`${startDate}T00:00:00.000Z`) : defaultStart;
    const todayStart = new Date(now);
    todayStart.setHours(0, 0, 0, 0);

    const [allTx, products, customers, movements, emps] = await Promise.all([
      offlineDb.cachedTransactions.toArray(),
      offlineDb.products.toArray(),
      offlineDb.customers.toArray(),
      offlineDb.inventoryMovements.toArray(),
      offlineDb.employees.toArray(),
    ]);

    const activeProducts = products.filter((p) => p.isActive);
    const completed = allTx.filter((t) => t.status === 'COMPLETED');
    const todayTx = completed.filter((t) => new Date(t.createdAt) >= todayStart);
    const rangeTx = completed
      .filter((t) => new Date(t.createdAt) >= start && new Date(t.createdAt) <= end)
      .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());

    const todaysSales = roundMoney(todayTx.reduce((s, t) => s + Number(t.totalAmount), 0));
    const todaysProfit = roundMoney(
      todayTx.reduce((s, t) => s + (Number(t.totalAmount) - Number(t.taxAmount) - Number(t.estimatedCost || 0)), 0)
    );

    const dailyMap = new Map<string, { date: string; sales: number; profit: number; count: number }>();
    const weeklyMap = new Map<string, { week: string; sales: number; count: number }>();
    const monthlyMap = new Map<string, { month: string; revenue: number; count: number }>();
    const paymentMap = new Map<string, { method: string; amount: number; count: number }>();
    const prodPerfMap = new Map<string, { productId: string; name: string; sku: string; qtySold: number; revenue: number }>();

    let rangeSales = 0;
    let rangeProfit = 0;

    for (const tx of rangeTx) {
      const total = Number(tx.totalAmount);
      const profit = total - Number(tx.taxAmount) - Number(tx.estimatedCost || 0);
      rangeSales = roundMoney(rangeSales + total);
      rangeProfit = roundMoney(rangeProfit + profit);

      const d = new Date(tx.createdAt);
      const dayKey = d.toISOString().slice(0, 10);
      const de = dailyMap.get(dayKey) || { date: dayKey, sales: 0, profit: 0, count: 0 };
      de.sales = roundMoney(de.sales + total);
      de.profit = roundMoney(de.profit + profit);
      de.count += 1;
      dailyMap.set(dayKey, de);

      const w = new Date(d);
      const diff = w.getDay() === 0 ? -6 : 1 - w.getDay();
      w.setDate(w.getDate() + diff);
      const wkKey = w.toISOString().slice(0, 10);
      const we = weeklyMap.get(wkKey) || { week: wkKey, sales: 0, count: 0 };
      we.sales = roundMoney(we.sales + total);
      we.count += 1;
      weeklyMap.set(wkKey, we);

      const mKey = dayKey.slice(0, 7);
      const me = monthlyMap.get(mKey) || { month: mKey, revenue: 0, count: 0 };
      me.revenue = roundMoney(me.revenue + total);
      me.count += 1;
      monthlyMap.set(mKey, me);

      const pe = paymentMap.get(tx.paymentMethod) || { method: tx.paymentMethod, amount: 0, count: 0 };
      pe.amount = roundMoney(pe.amount + total);
      pe.count += 1;
      paymentMap.set(tx.paymentMethod, pe);

      for (const item of tx.items) {
        const pp = prodPerfMap.get(item.productId) || {
          productId: item.productId,
          name: item.productName,
          sku: item.sku,
          qtySold: 0,
          revenue: 0,
        };
        pp.qtySold += item.quantity;
        pp.revenue = roundMoney(pp.revenue + Number(item.lineTotal));
        prodPerfMap.set(item.productId, pp);
      }
    }

    const lowStock = activeProducts.filter((p) => p.currentStock <= p.minStock).sort((a, b) => a.currentStock - b.currentStock);
    const topSelling = Array.from(prodPerfMap.values()).sort((a, b) => b.qtySold - a.qtySold).slice(0, 6);
    const prodMap = new Map(products.map((p) => [p.id, p]));
    const empMap = new Map(emps.map((e) => [e.id, e]));

    const recentMovements = movements
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .slice(0, 10)
      .map((m) => ({
        ...m,
        product: { name: prodMap.get(m.productId)?.name || 'Product', sku: prodMap.get(m.productId)?.sku || '' },
        employee: m.employeeId ? { name: empMap.get(m.employeeId)?.name || 'Staff' } : undefined,
      }));

    return {
      summary: {
        todaysSales,
        todaysProfit,
        totalTransactions: rangeTx.length,
        rangeSales,
        rangeProfit,
        totalProducts: activeProducts.length,
        totalCustomers: customers.length,
        lowStockProducts: lowStock.length,
      },
      charts: {
        dailySales: Array.from(dailyMap.values()).slice(-14),
        weeklySales: Array.from(weeklyMap.values()).slice(-8),
        monthlyRevenue: Array.from(monthlyMap.values()).slice(-6),
        topSellingProducts: topSelling,
        paymentMethodBreakdown: Array.from(paymentMap.values()),
      },
      lists: {
        recentTransactions: allTx.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()).slice(0, 8),
        lowStockAlerts: lowStock.slice(0, 10),
        bestSellingProducts: topSelling.slice(0, 5),
        recentInventoryActivity: recentMovements,
      },
    } as T;
  }

  // 3. CATEGORIES
  if (pathname === '/categories' && method === 'GET') {
    requireRole();
    const cats = await offlineDb.categories.orderBy('name').toArray();
    return cats as T;
  }

  // 4. PRODUCTS
  if (pathname === '/products' && method === 'GET') {
    requireRole();
    const search = (query.get('search') || '').toLowerCase();
    const categoryId = query.get('categoryId') || '';
    const prods = await offlineDb.products.orderBy('name').toArray();
    return prods.filter((p) => {
      if (!p.isActive) return false;
      if (categoryId && p.categoryId !== categoryId) return false;
      if (search && !p.name.toLowerCase().includes(search) && !p.sku.toLowerCase().includes(search) && !(p.barcode || '').toLowerCase().includes(search)) {
        return false;
      }
      return true;
    }) as T;
  }

  if (pathname === '/products' && method === 'POST') {
    const user = requireRole(['ADMIN', 'MANAGER']);
    const cat = await offlineDb.categories.get(String(payload.categoryId));
    const newProd: Product = {
      id: `prod-${Date.now()}`,
      name: String(payload.name),
      sku: String(payload.sku).toUpperCase(),
      barcode: payload.barcode ? String(payload.barcode) : null,
      categoryId: String(payload.categoryId),
      category: cat,
      purchasePrice: Number(payload.purchasePrice),
      sellingPrice: Number(payload.sellingPrice),
      taxPercent: Number(payload.taxPercent ?? 15),
      currentStock: Number(payload.currentStock ?? 0),
      minStock: Number(payload.minStock ?? 5),
      unit: String(payload.unit ?? 'pcs'),
      imageUrl: String(payload.imageUrl || '/products/grocery.svg'),
      isActive: true,
    };
    await offlineDb.products.put(newProd);
    if (newProd.currentStock > 0) {
      await offlineDb.inventoryMovements.put({
        id: `mv-${Date.now()}`,
        productId: newProd.id,
        employeeId: user.id,
        type: 'STOCK_IN',
        quantityChange: newProd.currentStock,
        previousStock: 0,
        newStock: newProd.currentStock,
        reason: 'Initial opening stock on product creation',
        createdAt: new Date().toISOString(),
      });
    }
    await addAudit(user.id, 'PRODUCT_CREATED', 'Product', newProd.id, { sku: newProd.sku });
    return newProd as T;
  }

  if (pathname.startsWith('/products/') && method === 'PUT') {
    const user = requireRole(['ADMIN', 'MANAGER']);
    const id = pathname.split('/')[2];
    const existing = await offlineDb.products.get(id);
    if (!existing) throw new StandaloneApiError('Product not found.', 404);
    const cat = payload.categoryId ? await offlineDb.categories.get(String(payload.categoryId)) : existing.category;
    const updated: Product = {
      ...existing,
      ...(payload as Partial<Product>),
      category: cat,
      sku: payload.sku ? String(payload.sku).toUpperCase() : existing.sku,
    };
    await offlineDb.products.put(updated);
    await addAudit(user.id, 'PRODUCT_UPDATED', 'Product', id, { sku: updated.sku });
    return updated as T;
  }

  if (pathname.startsWith('/products/') && method === 'DELETE') {
    const user = requireRole(['ADMIN', 'MANAGER']);
    const id = pathname.split('/')[2];
    await offlineDb.products.update(id, { isActive: false });
    await addAudit(user.id, 'PRODUCT_DELETED', 'Product', id);
    return { message: 'Product archived.' } as T;
  }

  // 5. INVENTORY
  if (pathname === '/inventory/movements' && method === 'GET') {
    requireRole(['ADMIN', 'MANAGER']);
    const [mvs, prods, emps] = await Promise.all([
      offlineDb.inventoryMovements.toArray(),
      offlineDb.products.toArray(),
      offlineDb.employees.toArray(),
    ]);
    const pMap = new Map(prods.map((p) => [p.id, p]));
    const eMap = new Map(emps.map((e) => [e.id, e]));
    return mvs
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .slice(0, 100)
      .map((m) => ({
        ...m,
        product: pMap.get(m.productId) || { name: 'Product', sku: '', unit: 'pcs' },
        employee: m.employeeId ? eMap.get(m.employeeId) : undefined,
      })) as T;
  }

  if (pathname === '/inventory/valuation' && method === 'GET') {
    requireRole(['ADMIN', 'MANAGER']);
    const prods = (await offlineDb.products.toArray()).filter((p) => p.isActive);
    let totalUnits = 0;
    let totalCostValue = 0;
    let totalRetailValue = 0;
    let lowStockCount = 0;
    let outOfStockCount = 0;
    const items = prods.map((p) => {
      const costValue = roundMoney(p.currentStock * p.purchasePrice);
      const retailValue = roundMoney(p.currentStock * p.sellingPrice);
      totalUnits += p.currentStock;
      totalCostValue = roundMoney(totalCostValue + costValue);
      totalRetailValue = roundMoney(totalRetailValue + retailValue);
      if (p.currentStock <= 0) outOfStockCount++;
      if (p.currentStock <= p.minStock) lowStockCount++;
      return {
        id: p.id,
        name: p.name,
        sku: p.sku,
        category: p.category?.name || 'General',
        currentStock: p.currentStock,
        minStock: p.minStock,
        unit: p.unit,
        purchasePrice: p.purchasePrice,
        sellingPrice: p.sellingPrice,
        costValue,
        retailValue,
        potentialProfit: roundMoney(retailValue - costValue),
      };
    });
    return {
      summary: {
        totalSkus: prods.length,
        totalUnits,
        totalCostValue,
        totalRetailValue,
        potentialProfit: roundMoney(totalRetailValue - totalCostValue),
        lowStockCount,
        outOfStockCount,
      },
      items,
    } as T;
  }

  if (pathname === '/inventory/adjust' && method === 'POST') {
    const user = requireRole(['ADMIN', 'MANAGER']);
    const productId = String(payload.productId);
    const type = String(payload.type);
    const qty = Number(payload.quantity);
    const reason = String(payload.reason || 'Adjustment');
    const authNeg = Boolean(payload.authorizeNegativeStock) && user.role === 'ADMIN';
    const settings = await offlineDb.storeSettings.get(1);
    const prod = await offlineDb.products.get(productId);
    if (!prod) throw new StandaloneApiError('Product not found.', 404);

    const delta = type === 'STOCK_OUT' ? -Math.abs(qty) : type === 'STOCK_IN' ? Math.abs(qty) : qty;
    const nextStock = prod.currentStock + delta;
    if (nextStock < 0 && !settings?.allowNegativeStock && !authNeg) {
      throw new StandaloneApiError(
        `Insufficient stock for ${prod.name}. Available: ${prod.currentStock}.`,
        400,
        'NEGATIVE_STOCK_PREVENTED'
      );
    }
    await offlineDb.products.update(productId, { currentStock: nextStock });
    const movement = {
      id: `mv-${Date.now()}`,
      productId,
      employeeId: user.id,
      type,
      quantityChange: delta,
      previousStock: prod.currentStock,
      newStock: nextStock,
      reason,
      createdAt: new Date().toISOString(),
    };
    await offlineDb.inventoryMovements.put(movement);
    await addAudit(user.id, 'STOCK_ADJUST', 'Product', productId, { type, qty, newStock: nextStock });
    return { updatedProduct: { ...prod, currentStock: nextStock }, movement } as T;
  }

  // 6. TRANSACTIONS
  if (pathname === '/transactions' && method === 'GET') {
    const user = requireRole();
    const search = (query.get('search') || '').toLowerCase();
    const startDate = query.get('startDate');
    const endDate = query.get('endDate');
    const all = await offlineDb.cachedTransactions.toArray();
    return all
      .filter((tx) => {
        if (user.role === 'CASHIER' && tx.cashierId !== user.id) return false;
        if (startDate && new Date(tx.createdAt) < new Date(`${startDate}T00:00:00.000Z`)) return false;
        if (endDate && new Date(tx.createdAt) > new Date(`${endDate}T23:59:59.999Z`)) return false;
        if (
          search &&
          !tx.receiptNumber.toLowerCase().includes(search) &&
          !(tx.customer?.name || '').toLowerCase().includes(search) &&
          !(tx.cashier?.name || '').toLowerCase().includes(search)
        ) {
          return false;
        }
        return true;
      })
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()) as T;
  }

  if (pathname === '/transactions' && method === 'POST') {
    const user = requireRole();
    const idempotencyKey = String(payload.idempotencyKey || crypto.randomUUID());
    const existing = (await offlineDb.cachedTransactions.toArray()).find(
      (t) => t.idempotencyKey === idempotencyKey
    );
    if (existing) return existing as T;

    const settings = await offlineDb.storeSettings.get(1);
    const rawItems = (payload.items as { productId: string; quantity: number; discountAmount?: number }[]) || [];
    const resolvedItems: { product: Product; quantity: number; discountAmount: number }[] = [];
    for (const ri of rawItems) {
      const p = await offlineDb.products.get(ri.productId);
      if (!p) throw new StandaloneApiError('Product not found.', 400);
      if (p.currentStock < ri.quantity && !settings?.allowNegativeStock) {
        throw new StandaloneApiError(`Insufficient stock for ${p.name}. Available: ${p.currentStock}.`, 400);
      }
      resolvedItems.push({ product: p, quantity: ri.quantity, discountAmount: ri.discountAmount || 0 });
    }

    const totals = calculateTotals({
      items: resolvedItems,
      cartDiscountType: (payload.cartDiscountType as DiscountType) || 'NONE',
      cartDiscountValue: Number(payload.cartDiscountValue || 0),
      taxInclusive: Boolean(settings?.taxInclusive),
    });

    const pm = payload.paymentMethod as PaymentMethod;
    let amountReceived = Number(payload.amountReceived || 0);
    let changeGiven = 0;
    if (pm === 'CASH') {
      if (amountReceived < totals.totalAmount) {
        throw new StandaloneApiError('Cash received is less than grand total.', 400);
      }
      changeGiven = roundMoney(amountReceived - totals.totalAmount);
    } else if (pm === 'CUSTOMER_CREDIT') {
      amountReceived = 0;
    } else {
      amountReceived = totals.totalAmount;
    }

    const customerId = payload.customerId ? String(payload.customerId) : null;
    let customer: Customer | undefined;
    if (customerId) {
      customer = await offlineDb.customers.get(customerId);
      if (!customer) throw new StandaloneApiError('Selected customer not found.', 404);
      if (pm === 'CUSTOMER_CREDIT') {
        const nextBal = roundMoney(customer.outstandingBalance + totals.totalAmount);
        if (nextBal > customer.creditLimit) {
          throw new StandaloneApiError(`Credit limit exceeded for ${customer.name}.`, 400);
        }
        await offlineDb.customers.update(customerId, {
          outstandingBalance: nextBal,
          totalPurchases: roundMoney(customer.totalPurchases + totals.totalAmount),
        });
      } else {
        await offlineDb.customers.update(customerId, {
          totalPurchases: roundMoney(customer.totalPurchases + totals.totalAmount),
        });
      }
    }

    const receiptNumber = `NX7-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${String(Date.now()).slice(-4)}`;
    for (const ri of resolvedItems) {
      const nextStock = ri.product.currentStock - ri.quantity;
      await offlineDb.products.update(ri.product.id, { currentStock: nextStock });
      await offlineDb.inventoryMovements.put({
        id: `mv-${Date.now()}-${ri.product.id}`,
        productId: ri.product.id,
        employeeId: user.id,
        type: 'SALE',
        quantityChange: -ri.quantity,
        previousStock: ri.product.currentStock,
        newStock: nextStock,
        referenceId: receiptNumber,
        reason: `POS Sale ${receiptNumber}`,
        createdAt: new Date().toISOString(),
      });
    }

    const tx: Transaction = {
      id: `tx-${Date.now()}`,
      receiptNumber,
      idempotencyKey,
      cashierId: user.id,
      cashier: { id: user.id, name: user.name, employeeCode: user.employeeCode },
      customerId,
      customer: customer ? { id: customer.id, name: customer.name, phone: customer.phone } : null,
      subtotal: totals.subtotal,
      discountAmount: totals.discountAmount,
      cartDiscountType: (payload.cartDiscountType as DiscountType) || 'NONE',
      cartDiscountValue: Number(payload.cartDiscountValue || 0),
      taxAmount: totals.taxAmount,
      totalAmount: totals.totalAmount,
      estimatedCost: totals.estimatedCost,
      paymentMethod: pm,
      amountReceived,
      changeGiven,
      status: 'COMPLETED',
      isOfflineSynced: false,
      hasStockConflict: false,
      createdAt: new Date().toISOString(),
      items: totals.items,
    };
    await offlineDb.cachedTransactions.put(tx);
    await addAudit(user.id, 'TRANSACTION_CREATE', 'Transaction', tx.id, { receiptNumber, total: tx.totalAmount });
    return tx as T;
  }

  if (pathname.startsWith('/transactions/') && pathname.endsWith('/refund') && method === 'POST') {
    const user = requireRole();
    const txId = pathname.split('/')[2];
    let authBy = user;
    if (user.role === 'CASHIER') {
      const pin = String(payload.authorizerPin || '');
      if (!pin) throw new StandaloneApiError('Admin or Manager PIN required.', 403);
      const sups = (await offlineDb.employees.toArray()).filter((e) => e.isActive && (e.role === 'ADMIN' || e.role === 'MANAGER'));
      let matched: DemoEmployeeRecord | undefined;
      for (const s of sups) {
        if ((await hashPinBrowser(pin, s.employeeCode)) === s.pinHash) {
          matched = s;
          break;
        }
      }
      if (!matched) throw new StandaloneApiError('Invalid Admin/Manager PIN.', 403);
      authBy = matched;
    }

    const tx = await offlineDb.cachedTransactions.get(txId);
    if (!tx) throw new StandaloneApiError('Transaction not found.', 404);
    if (tx.status !== 'COMPLETED') throw new StandaloneApiError(`Transaction already ${tx.status}.`, 400);

    for (const item of tx.items) {
      const prod = await offlineDb.products.get(item.productId);
      if (prod) {
        const nextStock = prod.currentStock + item.quantity;
        await offlineDb.products.update(prod.id, { currentStock: nextStock });
        await offlineDb.inventoryMovements.put({
          id: `mv-ref-${Date.now()}-${prod.id}`,
          productId: prod.id,
          employeeId: authBy.id,
          type: 'REFUND',
          quantityChange: item.quantity,
          previousStock: prod.currentStock,
          newStock: nextStock,
          referenceId: tx.receiptNumber,
          reason: `REFUND: ${String(payload.reason || '')}`,
          createdAt: new Date().toISOString(),
        });
      }
    }

    if (tx.customerId) {
      const cust = await offlineDb.customers.get(tx.customerId);
      if (cust) {
        await offlineDb.customers.update(cust.id, {
          totalPurchases: roundMoney(Math.max(0, cust.totalPurchases - tx.totalAmount)),
          outstandingBalance:
            tx.paymentMethod === 'CUSTOMER_CREDIT'
              ? roundMoney(Math.max(0, cust.outstandingBalance - tx.totalAmount))
              : cust.outstandingBalance,
        });
      }
    }

    const updated: Transaction = {
      ...tx,
      status: 'REFUNDED',
      refundReason: String(payload.reason || ''),
      refundedAt: new Date().toISOString(),
    };
    await offlineDb.cachedTransactions.put(updated);
    await addAudit(authBy.id, 'TRANSACTION_REFUND', 'Transaction', tx.id, { receiptNumber: tx.receiptNumber });
    return updated as T;
  }

  // 7. CUSTOMERS
  if (pathname === '/customers' && method === 'GET') {
    requireRole();
    const search = (query.get('search') || '').toLowerCase();
    const list = await offlineDb.customers.orderBy('name').toArray();
    return list.filter((c) => !search || c.name.toLowerCase().includes(search) || c.phone.toLowerCase().includes(search)) as T;
  }

  if (pathname.startsWith('/customers/') && method === 'GET') {
    requireRole();
    const id = pathname.split('/')[2];
    const cust = await offlineDb.customers.get(id);
    if (!cust) throw new StandaloneApiError('Customer not found.', 404);
    const txs = (await offlineDb.cachedTransactions.toArray())
      .filter((t) => t.customerId === id)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    const pays = (await offlineDb.customerPayments.toArray())
      .filter((p) => p.customerId === id)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    return { ...cust, transactions: txs, payments: pays } as T;
  }

  if (pathname === '/customers' && method === 'POST') {
    const user = requireRole();
    const created: Customer = {
      id: `cust-${Date.now()}`,
      name: String(payload.name),
      phone: String(payload.phone),
      email: payload.email ? String(payload.email) : null,
      address: payload.address ? String(payload.address) : null,
      customerType: (payload.customerType as Customer['customerType']) || 'REGULAR',
      creditLimit: user.role === 'CASHIER' ? 0 : roundMoney(Number(payload.creditLimit || 0)),
      outstandingBalance: 0,
      totalPurchases: 0,
    };
    await offlineDb.customers.put(created);
    return created as T;
  }

  if (pathname.startsWith('/customers/') && !pathname.endsWith('/payments') && method === 'PUT') {
    requireRole(['ADMIN', 'MANAGER']);
    const id = pathname.split('/')[2];
    const existing = await offlineDb.customers.get(id);
    if (!existing) throw new StandaloneApiError('Customer not found.', 404);
    const updated = { ...existing, ...(payload as Partial<Customer>) };
    await offlineDb.customers.put(updated);
    return updated as T;
  }

  if (pathname.startsWith('/customers/') && pathname.endsWith('/payments') && method === 'POST') {
    const user = requireRole();
    const id = pathname.split('/')[2];
    const cust = await offlineDb.customers.get(id);
    if (!cust) throw new StandaloneApiError('Customer not found.', 404);
    const amount = Number(payload.amount);
    if (amount <= 0 || amount > cust.outstandingBalance) {
      throw new StandaloneApiError('Invalid payment amount.', 400);
    }
    const nextBal = roundMoney(cust.outstandingBalance - amount);
    await offlineDb.customers.update(id, { outstandingBalance: nextBal });
    const payment = {
      id: `cpay-${Date.now()}`,
      customerId: id,
      amount: roundMoney(amount),
      paymentMethod: String(payload.paymentMethod || 'CASH'),
      recordedById: user.id,
      createdAt: new Date().toISOString(),
    };
    await offlineDb.customerPayments.put(payment);
    return { customer: { ...cust, outstandingBalance: nextBal }, payment } as T;
  }

  // 8. SUPPLIERS
  if (pathname === '/suppliers' && method === 'GET') {
    requireRole(['ADMIN', 'MANAGER']);
    return (await offlineDb.suppliers.orderBy('name').toArray()) as T;
  }

  if (pathname.startsWith('/suppliers/') && method === 'GET') {
    requireRole(['ADMIN', 'MANAGER']);
    const id = pathname.split('/')[2];
    const sup = await offlineDb.suppliers.get(id);
    if (!sup) throw new StandaloneApiError('Supplier not found.', 404);
    const purchases = (await offlineDb.supplierPurchases.toArray()).filter((p) => p.supplierId === id);
    const payments = (await offlineDb.supplierPayments.toArray()).filter((p) => p.supplierId === id);
    return { ...sup, purchases, payments } as T;
  }

  if (pathname === '/suppliers' && method === 'POST') {
    requireRole(['ADMIN', 'MANAGER']);
    const sup: Supplier = {
      id: `sup-${Date.now()}`,
      name: String(payload.name),
      contactPerson: String(payload.contactPerson),
      phone: String(payload.phone),
      email: payload.email ? String(payload.email) : null,
      address: payload.address ? String(payload.address) : null,
      outstandingBalance: 0,
    };
    await offlineDb.suppliers.put(sup);
    return sup as T;
  }

  if (pathname.startsWith('/suppliers/') && !pathname.includes('/purchases') && !pathname.includes('/payments') && method === 'PUT') {
    requireRole(['ADMIN', 'MANAGER']);
    const id = pathname.split('/')[2];
    const existing = await offlineDb.suppliers.get(id);
    if (!existing) throw new StandaloneApiError('Supplier not found.', 404);
    const updated = { ...existing, ...(payload as Partial<Supplier>) };
    await offlineDb.suppliers.put(updated);
    return updated as T;
  }

  if (pathname.endsWith('/purchases') && pathname.startsWith('/suppliers/') && method === 'POST') {
    const user = requireRole(['ADMIN', 'MANAGER']);
    const supId = pathname.split('/')[2];
    const sup = await offlineDb.suppliers.get(supId);
    if (!sup) throw new StandaloneApiError('Supplier not found.', 404);
    const items = (payload.items as { productId: string; quantity: number; unitCost: number }[]) || [];
    let totalAmount = 0;
    const poItems = [];
    for (const item of items) {
      const prod = await offlineDb.products.get(item.productId);
      if (!prod) throw new StandaloneApiError('Product not found.', 404);
      const lineTotal = roundMoney(item.quantity * item.unitCost);
      totalAmount = roundMoney(totalAmount + lineTotal);
      const nextStock = prod.currentStock + item.quantity;
      await offlineDb.products.update(prod.id, { currentStock: nextStock, purchasePrice: roundMoney(item.unitCost) });
      await offlineDb.inventoryMovements.put({
        id: `mv-po-${Date.now()}-${prod.id}`,
        productId: prod.id,
        employeeId: user.id,
        type: 'STOCK_IN',
        quantityChange: item.quantity,
        previousStock: prod.currentStock,
        newStock: nextStock,
        reason: `Supplier Purchase from ${sup.name}`,
        createdAt: new Date().toISOString(),
      });
      poItems.push({
        id: `poi-${Date.now()}-${prod.id}`,
        productId: prod.id,
        quantity: item.quantity,
        unitCost: roundMoney(item.unitCost),
        lineTotal,
        product: { name: prod.name, sku: prod.sku },
      });
    }
    const amountPaid = roundMoney(Math.min(Number(payload.amountPaid || 0), totalAmount));
    const unpaid = roundMoney(totalAmount - amountPaid);
    if (unpaid > 0) {
      await offlineDb.suppliers.update(supId, {
        outstandingBalance: roundMoney(sup.outstandingBalance + unpaid),
      });
    }
    const po = {
      id: `po-${Date.now()}`,
      referenceNumber: `PO-${String(Date.now()).slice(-6)}`,
      supplierId: supId,
      recordedById: user.id,
      totalAmount,
      amountPaid,
      notes: String(payload.notes || ''),
      purchaseDate: new Date().toISOString(),
      items: poItems,
    };
    await offlineDb.supplierPurchases.put(po);
    return po as T;
  }

  if (pathname.endsWith('/payments') && pathname.startsWith('/suppliers/') && method === 'POST') {
    const user = requireRole(['ADMIN', 'MANAGER']);
    const supId = pathname.split('/')[2];
    const sup = await offlineDb.suppliers.get(supId);
    if (!sup) throw new StandaloneApiError('Supplier not found.', 404);
    const amount = Number(payload.amount);
    if (amount <= 0 || amount > sup.outstandingBalance) {
      throw new StandaloneApiError('Invalid payment amount.', 400);
    }
    const nextBal = roundMoney(sup.outstandingBalance - amount);
    await offlineDb.suppliers.update(supId, { outstandingBalance: nextBal });
    const pay = {
      id: `spay-${Date.now()}`,
      supplierId: supId,
      amount: roundMoney(amount),
      paymentMethod: String(payload.paymentMethod || 'CASH'),
      recordedById: user.id,
      createdAt: new Date().toISOString(),
    };
    await offlineDb.supplierPayments.put(pay);
    return { supplier: { ...sup, outstandingBalance: nextBal }, payment: pay } as T;
  }

  // 9. OFFLINE SYNC & CONFLICTS
  if (pathname === '/sync/transactions' && method === 'POST') {
    const user = requireRole();
    const list = (payload.transactions as { localTransactionId: string; idempotencyKey: string; receiptNumber: string; items: { productId: string; quantity: number }[] }[]) || [];
    const results = [];
    for (const tx of list) {
      const existing = (await offlineDb.cachedTransactions.toArray()).find((t) => t.idempotencyKey === tx.idempotencyKey);
      if (existing) {
        results.push({ localTransactionId: tx.localTransactionId, idempotencyKey: tx.idempotencyKey, status: 'DUPLICATE_SKIPPED', receiptNumber: existing.receiptNumber });
        continue;
      }
      // Note: enqueueOfflineSale already saved cachedTransaction & updated local stock; mark synced
      results.push({ localTransactionId: tx.localTransactionId, idempotencyKey: tx.idempotencyKey, status: 'SYNCED', receiptNumber: tx.receiptNumber });
      await addAudit(user.id, 'OFFLINE_SYNC_SUCCESS', 'Transaction', tx.localTransactionId);
    }
    return { results } as T;
  }

  if (pathname === '/sync/conflicts' && method === 'GET') {
    requireRole(['ADMIN', 'MANAGER']);
    return (await offlineDb.syncConflicts.toArray()) as T;
  }

  if (pathname.startsWith('/sync/conflicts/') && pathname.endsWith('/resolve') && method === 'POST') {
    const user = requireRole(['ADMIN']);
    const id = pathname.split('/')[3];
    const conf = await offlineDb.syncConflicts.get(id);
    if (!conf) throw new StandaloneApiError('Conflict not found.', 404);
    await offlineDb.syncConflicts.update(id, {
      status: payload.status as 'RESOLVED_ACCEPT' | 'RESOLVED_RESTOCK' | 'DISMISSED',
      resolutionNotes: String(payload.notes || ''),
    });
    await addAudit(user.id, 'SYNC_CONFLICT_RESOLVED', 'SyncConflict', id);
    return { ...conf, status: payload.status } as T;
  }

  // 10. REPORTS
  if (pathname === '/reports' && method === 'GET') {
    requireRole(['ADMIN', 'MANAGER']);
    const type = query.get('type') || 'daily_sales';
    const startDate = query.get('startDate');
    const endDate = query.get('endDate');
    const search = (query.get('search') || '').toLowerCase();
    const format = query.get('format') || 'json';

    const now = new Date();
    const end = endDate ? new Date(`${endDate}T23:59:59.999Z`) : now;
    const defaultStart = new Date(now);
    defaultStart.setDate(now.getDate() - 29);
    const start = startDate ? new Date(`${startDate}T00:00:00.000Z`) : defaultStart;

    const [txs, prods, custs] = await Promise.all([
      offlineDb.cachedTransactions.toArray(),
      offlineDb.products.toArray(),
      offlineDb.customers.toArray(),
    ]);
    const completed = txs.filter(
      (t) => t.status === 'COMPLETED' && new Date(t.createdAt) >= start && new Date(t.createdAt) <= end
    );

    let columns: string[] = [];
    let rows: Record<string, string | number>[] = [];

    if (type === 'daily_sales' || type === 'weekly_sales' || type === 'monthly_sales') {
      const buckets = new Map<string, { p: string; tx: number; sub: number; disc: number; tax: number; tot: number; prof: number }>();
      for (const tx of completed) {
        const d = new Date(tx.createdAt);
        let key = d.toISOString().slice(0, 10);
        if (type === 'weekly_sales') {
          const w = new Date(d);
          w.setDate(w.getDate() - (w.getDay() === 0 ? 6 : w.getDay() - 1));
          key = `Week of ${w.toISOString().slice(0, 10)}`;
        } else if (type === 'monthly_sales') {
          key = key.slice(0, 7);
        }
        const b = buckets.get(key) || { p: key, tx: 0, sub: 0, disc: 0, tax: 0, tot: 0, prof: 0 };
        b.tx += 1;
        b.sub = roundMoney(b.sub + tx.subtotal);
        b.disc = roundMoney(b.disc + tx.discountAmount);
        b.tax = roundMoney(b.tax + tx.taxAmount);
        b.tot = roundMoney(b.tot + tx.totalAmount);
        b.prof = roundMoney(b.prof + (tx.totalAmount - tx.taxAmount - (tx.estimatedCost || 0)));
        buckets.set(key, b);
      }
      columns = ['Period', 'Transactions', 'Subtotal', 'Discount', 'Tax', 'Total Sales', 'Est. Profit'];
      rows = Array.from(buckets.values()).map((b) => ({
        Period: b.p,
        Transactions: b.tx,
        Subtotal: b.sub,
        Discount: b.disc,
        Tax: b.tax,
        'Total Sales': b.tot,
        'Est. Profit': b.prof,
      }));
    } else if (type === 'product_performance') {
      const pMap = new Map(prods.map((p) => [p.id, p]));
      const m = new Map<string, { sku: string; name: string; cat: string; qty: number; rev: number; cost: number }>();
      for (const tx of completed) {
        for (const it of tx.items) {
          const prod = pMap.get(it.productId);
          const cur = m.get(it.productId) || {
            sku: it.sku,
            name: it.productName,
            cat: prod?.category?.name || 'General',
            qty: 0,
            rev: 0,
            cost: 0,
          };
          cur.qty += it.quantity;
          cur.rev = roundMoney(cur.rev + it.lineTotal);
          cur.cost = roundMoney(cur.cost + (it.costPrice || prod?.purchasePrice || 0) * it.quantity);
          m.set(it.productId, cur);
        }
      }
      columns = ['SKU', 'Product', 'Category', 'Units Sold', 'Revenue', 'Est. Cost', 'Est. Profit'];
      rows = Array.from(m.values()).map((x) => ({
        SKU: x.sku,
        Product: x.name,
        Category: x.cat,
        'Units Sold': x.qty,
        Revenue: x.rev,
        'Est. Cost': x.cost,
        'Est. Profit': roundMoney(x.rev - x.cost),
      }));
    } else if (type === 'category_performance') {
      const pMap = new Map(prods.map((p) => [p.id, p]));
      const m = new Map<string, { cat: string; units: number; rev: number }>();
      for (const tx of completed) {
        for (const it of tx.items) {
          const cat = pMap.get(it.productId)?.category?.name || 'General';
          const cur = m.get(cat) || { cat, units: 0, rev: 0 };
          cur.units += it.quantity;
          cur.rev = roundMoney(cur.rev + it.lineTotal);
          m.set(cat, cur);
        }
      }
      columns = ['Category', 'Units Sold', 'Total Revenue'];
      rows = Array.from(m.values()).map((x) => ({ Category: x.cat, 'Units Sold': x.units, 'Total Revenue': x.rev }));
    } else if (type === 'cashier_performance') {
      const m = new Map<string, { code: string; name: string; count: number; total: number }>();
      for (const tx of completed) {
        const cur = m.get(tx.cashierId) || {
          code: tx.cashier?.employeeCode || 'EMP',
          name: tx.cashier?.name || 'Staff',
          count: 0,
          total: 0,
        };
        cur.count += 1;
        cur.total = roundMoney(cur.total + tx.totalAmount);
        m.set(tx.cashierId, cur);
      }
      columns = ['Employee Code', 'Staff Name', 'Transactions', 'Total Sales', 'Avg Basket'];
      rows = Array.from(m.values()).map((x) => ({
        'Employee Code': x.code,
        'Staff Name': x.name,
        Transactions: x.count,
        'Total Sales': x.total,
        'Avg Basket': roundMoney(x.total / Math.max(1, x.count)),
      }));
    } else if (type === 'payment_methods') {
      const m = new Map<string, { method: string; count: number; amount: number }>();
      for (const tx of completed) {
        const cur = m.get(tx.paymentMethod) || { method: tx.paymentMethod, count: 0, amount: 0 };
        cur.count += 1;
        cur.amount = roundMoney(cur.amount + tx.totalAmount);
        m.set(tx.paymentMethod, cur);
      }
      columns = ['Payment Method', 'Transactions', 'Total Amount'];
      rows = Array.from(m.values()).map((x) => ({ 'Payment Method': x.method, Transactions: x.count, 'Total Amount': x.amount }));
    } else if (type === 'inventory_valuation' || type === 'low_stock') {
      const list = prods.filter((p) => p.isActive && (type === 'low_stock' ? p.currentStock <= p.minStock : true));
      columns = ['SKU', 'Product', 'Category', 'Stock', 'Min Stock', 'Cost Price', 'Sell Price', 'Cost Valuation', 'Retail Valuation'];
      rows = list.map((p) => ({
        SKU: p.sku,
        Product: p.name,
        Category: p.category?.name || 'General',
        Stock: p.currentStock,
        'Min Stock': p.minStock,
        'Cost Price': p.purchasePrice,
        'Sell Price': p.sellingPrice,
        'Cost Valuation': roundMoney(p.currentStock * p.purchasePrice),
        'Retail Valuation': roundMoney(p.currentStock * p.sellingPrice),
      }));
    } else if (type === 'customer_credit') {
      columns = ['Customer', 'Phone', 'Type', 'Credit Limit', 'Outstanding Balance', 'Available Credit', 'Total Purchases'];
      rows = custs.map((c) => ({
        Customer: c.name,
        Phone: c.phone,
        Type: c.customerType,
        'Credit Limit': c.creditLimit,
        'Outstanding Balance': c.outstandingBalance,
        'Available Credit': roundMoney(Math.max(0, c.creditLimit - c.outstandingBalance)),
        'Total Purchases': c.totalPurchases,
      }));
    }

    if (search) {
      rows = rows.filter((r) => Object.values(r).some((v) => String(v).toLowerCase().includes(search)));
    }
    if (format === 'csv') {
      return toCsv(columns, rows.map((r) => columns.map((c) => r[c]))) as T;
    }
    return { type, columns, rows } as T;
  }

  // 11. SETTINGS
  if (pathname === '/settings/public' && method === 'GET') {
    return (await offlineDb.storeSettings.get(1)) as T;
  }

  if (pathname === '/settings' && method === 'GET') {
    requireRole(['ADMIN']);
    const [settings, emps, logs] = await Promise.all([
      offlineDb.storeSettings.get(1),
      offlineDb.employees.toArray(),
      offlineDb.auditLogs.toArray(),
    ]);
    const eMap = new Map(emps.map((e) => [e.id, e]));
    return {
      settings,
      employees: emps.map(({ pinHash: _p, recoveryCodeHash: _r, ...rest }) => rest),
      auditLogs: logs
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
        .slice(0, 40)
        .map((l) => ({
          ...l,
          employee: l.employeeId ? eMap.get(l.employeeId) || null : null,
        })),
    } as T;
  }

  if (pathname === '/settings' && method === 'PUT') {
    const user = requireRole(['ADMIN']);
    const current = await offlineDb.storeSettings.get(1);
    const updated = { ...current, ...(payload as Partial<StoreSettings>), id: 1 } as StoreSettings;
    await offlineDb.storeSettings.put(updated);
    await addAudit(user.id, 'SETTINGS_UPDATED', 'StoreSettings', '1', payload);
    return updated as T;
  }

  if (pathname === '/settings/employees' && method === 'POST') {
    const user = requireRole(['ADMIN']);
    const code = String(payload.employeeCode).toUpperCase();
    const pinHash = await hashPinBrowser(String(payload.pin), code);
    const emp: DemoEmployeeRecord = {
      id: `emp-${Date.now()}`,
      employeeCode: code,
      name: String(payload.name),
      email: payload.email ? String(payload.email) : null,
      phone: payload.phone ? String(payload.phone) : null,
      role: payload.role as Role,
      isActive: true,
      pinHash,
    };
    await offlineDb.employees.put(emp);
    await addAudit(user.id, 'EMPLOYEE_CREATED', 'Employee', emp.id, { code });
    return emp as T;
  }

  if (pathname.startsWith('/settings/employees/') && method === 'PUT') {
    const user = requireRole(['ADMIN']);
    const id = pathname.split('/')[3];
    const existing = await offlineDb.employees.get(id);
    if (!existing) throw new StandaloneApiError('Employee not found.', 404);
    const nextPinHash = payload.newPin
      ? await hashPinBrowser(String(payload.newPin), existing.employeeCode)
      : existing.pinHash;
    const updated: DemoEmployeeRecord = {
      ...existing,
      ...(payload as Partial<DemoEmployeeRecord>),
      pinHash: nextPinHash,
    };
    await offlineDb.employees.put(updated);
    await addAudit(user.id, 'EMPLOYEE_UPDATED', 'Employee', id);
    return updated as T;
  }

  if (pathname === '/settings/demo-reset' && method === 'POST') {
    requireRole(['ADMIN']);
    await ensureDemoSeeded(true);
    return { message: 'Default store data restored.' } as T;
  }

  throw new StandaloneApiError(`Standalone endpoint not found: ${method} ${pathname}`, 404, 'NOT_FOUND');
}
