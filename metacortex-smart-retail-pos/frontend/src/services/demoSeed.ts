import { offlineDb, DemoEmployeeRecord } from '../db/dexie';
import { Category, Customer, PaymentMethod, Product, StoreSettings, Supplier, Transaction } from '../types';

export function roundMoney(v: number): number {
  return Math.round((v + Number.EPSILON) * 100) / 100;
}

export async function hashPinBrowser(pin: string, salt: string): Promise<string> {
  const input = `${salt}:${pin}`;
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const data = new TextEncoder().encode(input);
    const hashBuf = await crypto.subtle.digest('SHA-256', data);
    return Array.from(new Uint8Array(hashBuf))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  let h = 0;
  for (let i = 0; i < input.length; i++) {
    h = (h << 5) - h + input.charCodeAt(i);
    h |= 0;
  }
  return `fb-${Math.abs(h).toString(16)}`;
}

let seedPromise: Promise<void> | null = null;

export async function ensureDemoSeeded(force = false): Promise<void> {
  if (!force) {
    const flag = await offlineDb.appMeta.get('standaloneNexo7SeededV2');
    if (flag?.value === 'true') {
      return;
    }
    if (seedPromise) return seedPromise;
  }

  const run = async () => {
    await offlineDb.transaction(
      'rw',
      [
        offlineDb.storeSettings,
        offlineDb.employees,
        offlineDb.categories,
        offlineDb.products,
        offlineDb.customers,
        offlineDb.suppliers,
        offlineDb.supplierPurchases,
        offlineDb.supplierPayments,
        offlineDb.customerPayments,
        offlineDb.cachedTransactions,
        offlineDb.inventoryMovements,
        offlineDb.syncConflicts,
        offlineDb.auditLogs,
        offlineDb.pendingTransactions,
        offlineDb.appMeta,
      ],
      async () => {
        await Promise.all([
          offlineDb.storeSettings.clear(),
          offlineDb.employees.clear(),
          offlineDb.categories.clear(),
          offlineDb.products.clear(),
          offlineDb.customers.clear(),
          offlineDb.suppliers.clear(),
          offlineDb.supplierPurchases.clear(),
          offlineDb.supplierPayments.clear(),
          offlineDb.customerPayments.clear(),
          offlineDb.cachedTransactions.clear(),
          offlineDb.inventoryMovements.clear(),
          offlineDb.syncConflicts.clear(),
          offlineDb.auditLogs.clear(),
          offlineDb.pendingTransactions.clear(),
        ]);

        const defaultSettings: StoreSettings = {
          id: 1,
          storeName: 'NEXO7 SMART RETAIL STORE',
          brandName: 'Nexo7 Smart Retail POS',
          address: 'Shop 14, Vilakazi Business Hub, Orlando West, Soweto, 1804',
          phone: '+27 11 555 0194',
          email: 'sales@nexo7retail.co.za',
          currencyCode: 'ZAR',
          currencySymbol: 'R',
          defaultTaxRate: 15,
          taxInclusive: false,
          receiptHeader: 'VAT Reg: 4120294812 | Soweto Flagship Branch',
          receiptFooter: 'Thank you for shopping!',
          allowNegativeStock: false,
          language: 'en',
        };
        await offlineDb.storeSettings.put(defaultSettings);

        const employees: DemoEmployeeRecord[] = [
          {
            id: 'emp-001',
            employeeCode: 'EMP001',
            name: 'Thabo Mokoena',
            email: 'thabo.admin@nexo7retail.co.za',
            phone: '+27 82 411 2201',
            role: 'ADMIN',
            isActive: true,
            pinHash: await hashPinBrowser('1234', 'EMP001'),
            recoveryCodeHash: await hashPinBrowser('NEXO7-ADMIN-2026', 'EMP001-REC'),
          },
          {
            id: 'emp-002',
            employeeCode: 'EMP002',
            name: 'Nomsa Dlamini',
            email: 'nomsa.manager@nexo7retail.co.za',
            phone: '+27 83 512 3302',
            role: 'MANAGER',
            isActive: true,
            pinHash: await hashPinBrowser('5678', 'EMP002'),
          },
          {
            id: 'emp-003',
            employeeCode: 'EMP003',
            name: 'Sipho Ndlovu',
            email: 'sipho.cashier@nexo7retail.co.za',
            phone: '+27 84 613 4403',
            role: 'CASHIER',
            isActive: true,
            pinHash: await hashPinBrowser('123456', 'EMP003'),
          },
        ];
        await offlineDb.employees.bulkPut(employees);

        const categories: Category[] = [
          { id: 'cat-1', name: 'Beverages', description: 'Cold drinks, water, juices & iced teas', color: '#2563EB' },
          { id: 'cat-2', name: 'Snacks', description: 'Chips, sweets, nuts & biscuits', color: '#D97706' },
          { id: 'cat-3', name: 'Groceries', description: 'Staple foods, bread, maize meal & oil', color: '#16A34A' },
          { id: 'cat-4', name: 'Dairy', description: 'Milk, amasi, eggs & cheese', color: '#0891B2' },
          { id: 'cat-5', name: 'Household', description: 'Cleaning supplies, paper & candles', color: '#4F46E5' },
          { id: 'cat-6', name: 'Personal Care', description: 'Soap, toothpaste & body care', color: '#DB2777' },
        ];
        await offlineDb.categories.bulkPut(categories);
        const catByName = new Map(categories.map((c) => [c.name, c]));

        const specs = [
          { name: 'Coca-Cola 500ml', sku: 'BEV-001', barcode: '6001134000011', cat: 'Beverages', cost: 12.5, sell: 18.0, stock: 48, min: 12, unit: 'bottle', img: '/products/beverage.svg' },
          { name: 'Pepsi 500ml', sku: 'BEV-002', barcode: '6001134000028', cat: 'Beverages', cost: 11.0, sell: 16.5, stock: 36, min: 10, unit: 'bottle', img: '/products/beverage.svg' },
          { name: 'Bottled Water 500ml', sku: 'BEV-003', barcode: '6001134000035', cat: 'Beverages', cost: 5.5, sell: 10.0, stock: 60, min: 15, unit: 'bottle', img: '/products/water.svg' },
          { name: 'Energade Sports Drink 500ml', sku: 'BEV-004', barcode: '6001134000042', cat: 'Beverages', cost: 11.5, sell: 17.0, stock: 6, min: 10, unit: 'bottle', img: '/products/beverage.svg' },
          { name: 'Rooibos Iced Tea 500ml', sku: 'BEV-005', barcode: '6001134000059', cat: 'Beverages', cost: 12.8, sell: 19.0, stock: 24, min: 8, unit: 'bottle', img: '/products/beverage.svg' },
          { name: 'Potato Chips Simba 120g', sku: 'SNK-001', barcode: '6001134000066', cat: 'Snacks', cost: 14.5, sell: 22.0, stock: 40, min: 10, unit: 'pack', img: '/products/snack.svg' },
          { name: 'NikNaks Cheese 135g', sku: 'SNK-002', barcode: '6001134000073', cat: 'Snacks', cost: 9.0, sell: 14.0, stock: 55, min: 12, unit: 'pack', img: '/products/snack.svg' },
          { name: 'Salted Peanuts 100g', sku: 'SNK-003', barcode: '6001134000080', cat: 'Snacks', cost: 9.5, sell: 15.0, stock: 4, min: 8, unit: 'pack', img: '/products/snack.svg' },
          { name: 'Lunch Bar Chocolate 48g', sku: 'SNK-004', barcode: '6001134000097', cat: 'Snacks', cost: 10.5, sell: 16.0, stock: 32, min: 10, unit: 'bar', img: '/products/snack.svg' },
          { name: 'Cream Crackers 200g', sku: 'SNK-005', barcode: '6001134000103', cat: 'Snacks', cost: 16.0, sell: 24.0, stock: 22, min: 6, unit: 'pack', img: '/products/snack.svg' },
          { name: 'Bread (White Loaf 700g)', sku: 'GRC-001', barcode: '6001134000110', cat: 'Groceries', cost: 14.5, sell: 19.5, stock: 28, min: 10, unit: 'loaf', img: '/products/grocery.svg' },
          { name: 'Bread (Brown Loaf 700g)', sku: 'GRC-002', barcode: '6001134000127', cat: 'Groceries', cost: 13.0, sell: 17.5, stock: 25, min: 10, unit: 'loaf', img: '/products/grocery.svg' },
          { name: 'Sugar 1kg', sku: 'GRC-003', barcode: '6001134000134', cat: 'Groceries', cost: 25.5, sell: 34.0, stock: 30, min: 8, unit: 'pack', img: '/products/grocery.svg' },
          { name: 'Rice 2kg', sku: 'GRC-004', barcode: '6001134000141', cat: 'Groceries', cost: 31.0, sell: 42.0, stock: 24, min: 8, unit: 'bag', img: '/products/grocery.svg' },
          { name: 'Cooking Oil 750ml', sku: 'GRC-005', barcode: '6001134000158', cat: 'Groceries', cost: 27.0, sell: 36.0, stock: 5, min: 8, unit: 'bottle', img: '/products/grocery.svg' },
          { name: 'Maize Meal 2.5kg', sku: 'GRC-006', barcode: '6001134000165', cat: 'Groceries', cost: 28.5, sell: 39.0, stock: 35, min: 10, unit: 'bag', img: '/products/grocery.svg' },
          { name: 'Baked Beans 410g', sku: 'GRC-007', barcode: '6001134000172', cat: 'Groceries', cost: 12.8, sell: 18.5, stock: 42, min: 10, unit: 'tin', img: '/products/grocery.svg' },
          { name: 'Milk Full Cream 1L', sku: 'DRY-001', barcode: '6001134000189', cat: 'Dairy', cost: 16.5, sell: 23.0, stock: 20, min: 8, unit: 'carton', img: '/products/dairy.svg' },
          { name: 'Eggs Large (18 Tray)', sku: 'DRY-002', barcode: '6001134000196', cat: 'Dairy', cost: 48.0, sell: 64.0, stock: 14, min: 6, unit: 'tray', img: '/products/dairy.svg' },
          { name: 'Amasi Cultured Milk 1L', sku: 'DRY-003', barcode: '6001134000202', cat: 'Dairy', cost: 18.5, sell: 26.0, stock: 3, min: 6, unit: 'bottle', img: '/products/dairy.svg' },
          { name: 'Cheddar Cheese 200g', sku: 'DRY-004', barcode: '6001134000219', cat: 'Dairy', cost: 33.0, sell: 45.0, stock: 16, min: 5, unit: 'block', img: '/products/dairy.svg' },
          { name: 'Dishwashing Liquid 750ml', sku: 'HSH-001', barcode: '6001134000226', cat: 'Household', cost: 27.0, sell: 38.0, stock: 22, min: 6, unit: 'bottle', img: '/products/household.svg' },
          { name: 'Washing Powder 1kg', sku: 'HSH-002', barcode: '6001134000233', cat: 'Household', cost: 35.5, sell: 49.0, stock: 18, min: 6, unit: 'pack', img: '/products/household.svg' },
          { name: 'Toilet Paper 4-Pack', sku: 'HSH-003', barcode: '6001134000240', cat: 'Household', cost: 22.0, sell: 32.0, stock: 26, min: 8, unit: 'pack', img: '/products/household.svg' },
          { name: 'Household Bleach 750ml', sku: 'HSH-004', barcode: '6001134000257', cat: 'Household', cost: 16.0, sell: 24.0, stock: 4, min: 6, unit: 'bottle', img: '/products/household.svg' },
          { name: 'Household Candles 6-Pack', sku: 'HSH-005', barcode: '6001134000264', cat: 'Household', cost: 19.0, sell: 28.0, stock: 30, min: 8, unit: 'pack', img: '/products/household.svg' },
          { name: 'Bath Soap 175g', sku: 'PRS-001', barcode: '6001134000271', cat: 'Personal Care', cost: 10.5, sell: 16.0, stock: 45, min: 10, unit: 'bar', img: '/products/personal.svg' },
          { name: 'Herbal Toothpaste 100ml', sku: 'PRS-002', barcode: '6001134000288', cat: 'Personal Care', cost: 17.0, sell: 25.0, stock: 28, min: 8, unit: 'tube', img: '/products/personal.svg' },
          { name: 'Petroleum Jelly 250ml', sku: 'PRS-003', barcode: '6001134000295', cat: 'Personal Care', cost: 20.0, sell: 29.0, stock: 24, min: 6, unit: 'jar', img: '/products/personal.svg' },
          { name: 'Roll-On Deodorant 50ml', sku: 'PRS-004', barcode: '6001134000301', cat: 'Personal Care', cost: 23.5, sell: 34.0, stock: 19, min: 6, unit: 'bottle', img: '/products/personal.svg' },
        ];

        const products: Product[] = specs.map((s, idx) => {
          const category = catByName.get(s.cat)!;
          return {
            id: `prod-${String(idx + 1).padStart(3, '0')}`,
            name: s.name,
            sku: s.sku,
            barcode: s.barcode,
            categoryId: category.id,
            category,
            purchasePrice: s.cost,
            sellingPrice: s.sell,
            taxPercent: 15,
            currentStock: s.stock,
            minStock: s.min,
            unit: s.unit,
            imageUrl: s.img,
            isActive: true,
          };
        });
        await offlineDb.products.bulkPut(products);

        const customers: Customer[] = [
          { id: 'cust-01', name: 'Gogo Zanele Khumalo', phone: '+27 82 100 1001', email: 'zanele.k@example.co.za', address: '1422 Vilakazi St, Orlando West', customerType: 'CREDIT', creditLimit: 1500, outstandingBalance: 340, totalPurchases: 2450 },
          { id: 'cust-02', name: 'Bongani Sithole', phone: '+27 83 100 1002', email: 'bongani.s@example.co.za', address: '88 Mofokeng Rd, Diepkloof', customerType: 'REGULAR', creditLimit: 800, outstandingBalance: 120, totalPurchases: 1890 },
          { id: 'cust-03', name: 'Precious Mabena', phone: '+27 84 100 1003', email: 'precious.m@example.co.za', address: '19 Meadowlands Zone 3', customerType: 'CREDIT', creditLimit: 2000, outstandingBalance: 580, totalPurchases: 3120 },
          { id: 'cust-04', name: 'Tshepo Radebe', phone: '+27 72 100 1004', email: 'tshepo.r@example.co.za', address: '54 Pimville Zone 5', customerType: 'WHOLESALE', creditLimit: 5000, outstandingBalance: 950, totalPurchases: 8400 },
          { id: 'cust-05', name: 'Lindiwe Nkosi', phone: '+27 73 100 1005', email: 'lindiwe.n@example.co.za', address: '310 Dobsonville Ext 2', customerType: 'REGULAR', creditLimit: 500, outstandingBalance: 0, totalPurchases: 1120 },
          { id: 'cust-06', name: 'Kagiso Modise', phone: '+27 74 100 1006', email: 'kagiso.m@example.co.za', address: '712 Jabulani Central', customerType: 'CREDIT', creditLimit: 1200, outstandingBalance: 215, totalPurchases: 1640 },
          { id: 'cust-07', name: 'Nokuthula Zulu', phone: '+27 82 100 1007', email: 'nokuthula.z@example.co.za', address: '22 Zola North', customerType: 'REGULAR', creditLimit: 600, outstandingBalance: 0, totalPurchases: 980 },
          { id: 'cust-08', name: 'Mandla Zwane', phone: '+27 83 100 1008', email: 'mandla.z@example.co.za', address: '901 Chiawelo Ext 3', customerType: 'WHOLESALE', creditLimit: 4000, outstandingBalance: 420, totalPurchases: 5230 },
          { id: 'cust-09', name: 'Palesa Mthembu', phone: '+27 84 100 1009', email: 'palesa.m@example.co.za', address: '115 Protea Glen', customerType: 'REGULAR', creditLimit: 500, outstandingBalance: 0, totalPurchases: 760 },
          { id: 'cust-10', name: 'Siyabonga Gumede', phone: '+27 71 100 1010', email: 'siyabonga.g@example.co.za', address: '408 Rockville, Soweto', customerType: 'CREDIT', creditLimit: 1000, outstandingBalance: 150, totalPurchases: 1380 },
        ];
        await offlineDb.customers.bulkPut(customers);

        const suppliers: Supplier[] = [
          { id: 'sup-01', name: 'Soweto Beverage Distributors', contactPerson: 'Mpho Molefe', phone: '+27 11 492 1100', email: 'orders@sowetobev.co.za', address: 'Industria West, Johannesburg', outstandingBalance: 4200 },
          { id: 'sup-02', name: 'Gauteng Fresh Dairy & Eggs', contactPerson: 'Riaan van Wyk', phone: '+27 11 492 2200', email: 'supply@gautengfresh.co.za', address: 'City Deep Market, Johannesburg', outstandingBalance: 1850 },
          { id: 'sup-03', name: 'Ubuntu Cash & Carry Wholesalers', contactPerson: 'Dumisani Cele', phone: '+27 11 492 3300', email: 'sales@ubuntucashcarry.co.za', address: 'Aeroton Business Park', outstandingBalance: 6500 },
          { id: 'sup-04', name: 'Mzansi Bakery & Milling', contactPerson: 'Grace Nhlapo', phone: '+27 11 492 4400', email: 'dispatch@mzansimilling.co.za', address: 'Booysens Reserve, JHB', outstandingBalance: 0 },
          { id: 'sup-05', name: 'Kasi Hygiene & Home Supplies', contactPerson: 'Victor Masuku', phone: '+27 11 492 5500', email: 'accounts@kasihome.co.za', address: 'Crown Mines, Johannesburg', outstandingBalance: 1200 },
        ];
        await offlineDb.suppliers.bulkPut(suppliers);

        const now = new Date();
        for (let i = 0; i < 5; i++) {
          const sup = suppliers[i];
          const prodA = products[i * 4];
          const prodB = products[i * 4 + 1];
          const total = roundMoney(20 * prodA.purchasePrice + 15 * prodB.purchasePrice);
          const paid = i === 3 ? total : roundMoney(total * 0.6);
          const d = new Date(now.getTime() - (12 - i * 2) * 86400000).toISOString();
          await offlineDb.supplierPurchases.put({
            id: `po-demo-${i + 1}`,
            referenceNumber: `PO-2026-00${i + 1}`,
            supplierId: sup.id,
            recordedById: i % 2 === 0 ? employees[0].id : employees[1].id,
            totalAmount: total,
            amountPaid: paid,
            notes: 'Scheduled stock replenishment order',
            purchaseDate: d,
            items: [
              { id: `poi-${i}-1`, productId: prodA.id, quantity: 20, unitCost: prodA.purchasePrice, lineTotal: roundMoney(20 * prodA.purchasePrice), product: { name: prodA.name, sku: prodA.sku } },
              { id: `poi-${i}-2`, productId: prodB.id, quantity: 15, unitCost: prodB.purchasePrice, lineTotal: roundMoney(15 * prodB.purchasePrice), product: { name: prodB.name, sku: prodB.sku } },
            ],
          });
          await offlineDb.inventoryMovements.bulkPut([
            {
              id: `mv-po-${i}-1`,
              productId: prodA.id,
              employeeId: employees[0].id,
              type: 'STOCK_IN',
              quantityChange: 20,
              previousStock: Math.max(0, prodA.currentStock - 20),
              newStock: prodA.currentStock,
              referenceId: `PO-2026-00${i + 1}`,
              reason: `Restock from ${sup.name}`,
              createdAt: d,
            },
            {
              id: `mv-po-${i}-2`,
              productId: prodB.id,
              employeeId: employees[1].id,
              type: 'STOCK_IN',
              quantityChange: 15,
              previousStock: Math.max(0, prodB.currentStock - 15),
              newStock: prodB.currentStock,
              referenceId: `PO-2026-00${i + 1}`,
              reason: `Restock from ${sup.name}`,
              createdAt: d,
            },
          ]);
        }

        const pMethods: PaymentMethod[] = [
          'CASH',
          'CARD_SIMULATED',
          'UPI_SIMULATED',
          'CASH',
          'CARD_SIMULATED',
          'CUSTOMER_CREDIT',
        ];
        const txs: Transaction[] = [];

        for (let idx = 0; idx < 50; idx++) {
          const isToday = idx >= 42;
          const daysAgo = isToday ? 0 : Math.floor(((42 - idx) / 42) * 27) + 1;
          const txDate = new Date(now);
          txDate.setDate(now.getDate() - daysAgo);
          txDate.setHours(8 + (idx % 10), (idx * 17) % 59, (idx * 23) % 59, 0);
          if (txDate > now) {
            txDate.setTime(now.getTime() - (50 - idx) * 12 * 60000);
          }

          const itemCount = (idx % 4) + 1;
          let subtotal = 0;
          let itemDisc = 0;
          let taxAmount = 0;
          let estimatedCost = 0;
          const items = [];

          for (let j = 0; j < itemCount; j++) {
            const p = products[(idx * 3 + j * 5) % products.length];
            const qty = ((idx + j) % 3) + 1;
            const disc = idx % 7 === 0 && j === 0 ? 2 : 0;
            const lineGross = roundMoney(p.sellingPrice * qty);
            const net = roundMoney(lineGross - disc);
            const tax = roundMoney(net * (p.taxPercent / 100));
            const lineTotal = roundMoney(net + tax);
            subtotal = roundMoney(subtotal + lineGross);
            itemDisc = roundMoney(itemDisc + disc);
            taxAmount = roundMoney(taxAmount + tax);
            estimatedCost = roundMoney(estimatedCost + p.purchasePrice * qty);
            items.push({
              id: `txi-${idx}-${j}`,
              productId: p.id,
              productName: p.name,
              sku: p.sku,
              quantity: qty,
              unitPrice: p.sellingPrice,
              costPrice: p.purchasePrice,
              discountAmount: disc,
              taxPercent: p.taxPercent,
              taxAmount: tax,
              lineTotal,
            });
          }

          const totalAmount = roundMoney(subtotal - itemDisc + taxAmount);
          const pm = pMethods[idx % pMethods.length];
          const cust = pm === 'CUSTOMER_CREDIT' || idx % 2 === 0 ? customers[idx % customers.length] : null;
          const cashier = idx % 3 === 0 ? employees[1] : idx % 7 === 0 ? employees[0] : employees[2];
          const amountReceived = pm === 'CASH' ? Math.ceil(totalAmount / 10) * 10 : totalAmount;
          const changeGiven = pm === 'CASH' ? roundMoney(Math.max(0, amountReceived - totalAmount)) : 0;

          txs.push({
            id: `tx-demo-${1001 + idx}`,
            receiptNumber: `NX7-${1001 + idx}`,
            idempotencyKey: `seed-tx-${1001 + idx}`,
            cashierId: cashier.id,
            cashier: { id: cashier.id, name: cashier.name, employeeCode: cashier.employeeCode },
            customerId: cust?.id ?? null,
            customer: cust ? { id: cust.id, name: cust.name, phone: cust.phone } : null,
            subtotal,
            discountAmount: itemDisc,
            cartDiscountType: 'NONE',
            cartDiscountValue: 0,
            taxAmount,
            totalAmount,
            estimatedCost,
            paymentMethod: pm,
            amountReceived,
            changeGiven,
            status: idx === 18 ? 'REFUNDED' : 'COMPLETED',
            isOfflineSynced: false,
            hasStockConflict: false,
            refundReason: idx === 18 ? 'Customer returned damaged item' : null,
            refundedAt: idx === 18 ? txDate.toISOString() : null,
            createdAt: txDate.toISOString(),
            items,
          });
        }
        await offlineDb.cachedTransactions.bulkPut(txs);

        await offlineDb.auditLogs.put({
          id: 'audit-seed-1',
          employeeId: employees[0].id,
          action: 'SYSTEM_INIT',
          entity: 'System',
          details: 'Initialized NEXO7 SMART RETAIL STORE catalog, accounts, and transaction ledger.',
          createdAt: now.toISOString(),
        });

        await offlineDb.appMeta.put({ key: 'standaloneNexo7SeededV2', value: 'true' });
      }
    );
  };

  seedPromise = run().finally(() => {
    seedPromise = null;
  });
  return seedPromise;
}
