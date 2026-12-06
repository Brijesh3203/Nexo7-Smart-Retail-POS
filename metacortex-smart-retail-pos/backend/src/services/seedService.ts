import { PrismaClient, CustomerType, PaymentMethod, Role, TransactionStatus } from '@prisma/client';
import { hashSecret } from '../utils/security';
import { calculateTransactionTotals, roundMoney } from '../utils/calculations';
import { env } from '../config/env';

export async function seedDatabase(prisma: PrismaClient): Promise<void> {
  // Clear existing data in safe foreign-key order
  await prisma.auditLog.deleteMany();
  await prisma.syncConflict.deleteMany();
  await prisma.inventoryMovement.deleteMany();
  await prisma.transactionItem.deleteMany();
  await prisma.transaction.deleteMany();
  await prisma.customerPayment.deleteMany();
  await prisma.supplierPayment.deleteMany();
  await prisma.supplierPurchaseItem.deleteMany();
  await prisma.supplierPurchase.deleteMany();
  await prisma.product.deleteMany();
  await prisma.category.deleteMany();
  await prisma.customer.deleteMany();
  await prisma.supplier.deleteMany();
  await prisma.employee.deleteMany();

  // 1. Store Settings
  await prisma.storeSettings.upsert({
    where: { id: 1 },
    update: {
      storeName: 'NEXO7 SMART RETAIL STORE',
      brandName: 'Nexo7 Smart Retail POS',
      address: 'Shop 14, Vilakazi Business Hub, Orlando West, Soweto, 1804',
      phone: '+27 11 555 0194',
      email: 'sales@nexo7retail.co.za',
      currencyCode: 'ZAR',
      currencySymbol: 'R',
      defaultTaxRate: 15.0,
      taxInclusive: false,
      receiptHeader: 'VAT Reg: 4120294812 | Soweto Flagship Branch',
      receiptFooter: 'Thank you for shopping!',
      allowNegativeStock: false,
      language: 'en',
    },
    create: {
      id: 1,
      storeName: 'NEXO7 SMART RETAIL STORE',
      brandName: 'Nexo7 Smart Retail POS',
      address: 'Shop 14, Vilakazi Business Hub, Orlando West, Soweto, 1804',
      phone: '+27 11 555 0194',
      email: 'sales@nexo7retail.co.za',
      currencyCode: 'ZAR',
      currencySymbol: 'R',
      defaultTaxRate: 15.0,
      taxInclusive: false,
      receiptHeader: 'VAT Reg: 4120294812 | Soweto Flagship Branch',
      receiptFooter: 'Thank you for shopping!',
      allowNegativeStock: false,
      language: 'en',
    },
  });

  // 2. Employees (3 employees with hashed PINs)
  const adminPinHash = await hashSecret('1234');
  const managerPinHash = await hashSecret('5678');
  const cashierPinHash = await hashSecret('123456');
  const recoveryHash = await hashSecret(env.DEMO_ADMIN_RECOVERY_CODE);

  const employees = await Promise.all([
    prisma.employee.create({
      data: {
        employeeCode: 'EMP001',
        name: 'Thabo Mokoena',
        email: 'thabo.admin@nexo7retail.co.za',
        phone: '+27 82 411 2201',
        role: Role.ADMIN,
        pinHash: adminPinHash,
        recoveryCodeHash: recoveryHash,
        isActive: true,
      },
    }),
    prisma.employee.create({
      data: {
        employeeCode: 'EMP002',
        name: 'Nomsa Dlamini',
        email: 'nomsa.manager@nexo7retail.co.za',
        phone: '+27 83 512 3302',
        role: Role.MANAGER,
        pinHash: managerPinHash,
        isActive: true,
      },
    }),
    prisma.employee.create({
      data: {
        employeeCode: 'EMP003',
        name: 'Sipho Ndlovu',
        email: 'sipho.cashier@nexo7retail.co.za',
        phone: '+27 84 613 4403',
        role: Role.CASHIER,
        pinHash: cashierPinHash,
        isActive: true,
      },
    }),
  ]);

  const [admin, manager, cashier] = employees;

  // 3. Categories (6 categories)
  const categoryData = [
    { name: 'Beverages', description: 'Cold drinks, water, juices & iced teas', color: '#2563EB' },
    { name: 'Snacks', description: 'Chips, sweets, nuts & biscuits', color: '#D97706' },
    { name: 'Groceries', description: 'Staple foods, bread, maize meal & oil', color: '#16A34A' },
    { name: 'Dairy', description: 'Milk, amasi, eggs & cheese', color: '#0891B2' },
    { name: 'Household', description: 'Cleaning supplies, paper & candles', color: '#4F46E5' },
    { name: 'Personal Care', description: 'Soap, toothpaste & body care', color: '#DB2777' },
  ];

  const categoryMap: Record<string, string> = {};
  for (const cat of categoryData) {
    const created = await prisma.category.create({ data: cat });
    categoryMap[cat.name] = created.id;
  }

  // 4. 30 Realistic Township Convenience Store Products (ZAR)
  const productSpecs = [
    // Beverages (5)
    { name: 'Coca-Cola 500ml', sku: 'BEV-001', barcode: '6001134000011', category: 'Beverages', cost: 12.5, sell: 18.0, stock: 48, min: 12, unit: 'bottle', img: '/products/beverage.svg' },
    { name: 'Pepsi 500ml', sku: 'BEV-002', barcode: '6001134000028', category: 'Beverages', cost: 11.0, sell: 16.5, stock: 36, min: 10, unit: 'bottle', img: '/products/beverage.svg' },
    { name: 'Bottled Water 500ml', sku: 'BEV-003', barcode: '6001134000035', category: 'Beverages', cost: 5.5, sell: 10.0, stock: 60, min: 15, unit: 'bottle', img: '/products/water.svg' },
    { name: 'Energade Sports Drink 500ml', sku: 'BEV-004', barcode: '6001134000042', category: 'Beverages', cost: 11.5, sell: 17.0, stock: 6, min: 10, unit: 'bottle', img: '/products/beverage.svg' },
    { name: 'Rooibos Iced Tea 500ml', sku: 'BEV-005', barcode: '6001134000059', category: 'Beverages', cost: 12.8, sell: 19.0, stock: 24, min: 8, unit: 'bottle', img: '/products/beverage.svg' },

    // Snacks (5)
    { name: 'Potato Chips Simba 120g', sku: 'SNK-001', barcode: '6001134000066', category: 'Snacks', cost: 14.5, sell: 22.0, stock: 40, min: 10, unit: 'pack', img: '/products/snack.svg' },
    { name: 'NikNaks Cheese 135g', sku: 'SNK-002', barcode: '6001134000073', category: 'Snacks', cost: 9.0, sell: 14.0, stock: 55, min: 12, unit: 'pack', img: '/products/snack.svg' },
    { name: 'Salted Peanuts 100g', sku: 'SNK-003', barcode: '6001134000080', category: 'Snacks', cost: 9.5, sell: 15.0, stock: 4, min: 8, unit: 'pack', img: '/products/snack.svg' },
    { name: 'Lunch Bar Chocolate 48g', sku: 'SNK-004', barcode: '6001134000097', category: 'Snacks', cost: 10.5, sell: 16.0, stock: 32, min: 10, unit: 'bar', img: '/products/snack.svg' },
    { name: 'Cream Crackers 200g', sku: 'SNK-005', barcode: '6001134000103', category: 'Snacks', cost: 16.0, sell: 24.0, stock: 22, min: 6, unit: 'pack', img: '/products/snack.svg' },

    // Groceries (7)
    { name: 'Bread (White Loaf 700g)', sku: 'GRC-001', barcode: '6001134000110', category: 'Groceries', cost: 14.5, sell: 19.5, stock: 28, min: 10, unit: 'loaf', img: '/products/grocery.svg' },
    { name: 'Bread (Brown Loaf 700g)', sku: 'GRC-002', barcode: '6001134000127', category: 'Groceries', cost: 13.0, sell: 17.5, stock: 25, min: 10, unit: 'loaf', img: '/products/grocery.svg' },
    { name: 'Sugar 1kg', sku: 'GRC-003', barcode: '6001134000134', category: 'Groceries', cost: 25.5, sell: 34.0, stock: 30, min: 8, unit: 'pack', img: '/products/grocery.svg' },
    { name: 'Rice 2kg', sku: 'GRC-004', barcode: '6001134000141', category: 'Groceries', cost: 31.0, sell: 42.0, stock: 24, min: 8, unit: 'bag', img: '/products/grocery.svg' },
    { name: 'Cooking Oil 750ml', sku: 'GRC-005', barcode: '6001134000158', category: 'Groceries', cost: 27.0, sell: 36.0, stock: 5, min: 8, unit: 'bottle', img: '/products/grocery.svg' },
    { name: 'Maize Meal 2.5kg', sku: 'GRC-006', barcode: '6001134000165', category: 'Groceries', cost: 28.5, sell: 39.0, stock: 35, min: 10, unit: 'bag', img: '/products/grocery.svg' },
    { name: 'Baked Beans 410g', sku: 'GRC-007', barcode: '6001134000172', category: 'Groceries', cost: 12.8, sell: 18.5, stock: 42, min: 10, unit: 'tin', img: '/products/grocery.svg' },

    // Dairy (4)
    { name: 'Milk Full Cream 1L', sku: 'DRY-001', barcode: '6001134000189', category: 'Dairy', cost: 16.5, sell: 23.0, stock: 20, min: 8, unit: 'carton', img: '/products/dairy.svg' },
    { name: 'Eggs Large (18 Tray)', sku: 'DRY-002', barcode: '6001134000196', category: 'Dairy', cost: 48.0, sell: 64.0, stock: 14, min: 6, unit: 'tray', img: '/products/dairy.svg' },
    { name: 'Amasi Cultured Milk 1L', sku: 'DRY-003', barcode: '6001134000202', category: 'Dairy', cost: 18.5, sell: 26.0, stock: 3, min: 6, unit: 'bottle', img: '/products/dairy.svg' },
    { name: 'Cheddar Cheese 200g', sku: 'DRY-004', barcode: '6001134000219', category: 'Dairy', cost: 33.0, sell: 45.0, stock: 16, min: 5, unit: 'block', img: '/products/dairy.svg' },

    // Household (5)
    { name: 'Dishwashing Liquid 750ml', sku: 'HSH-001', barcode: '6001134000226', category: 'Household', cost: 27.0, sell: 38.0, stock: 22, min: 6, unit: 'bottle', img: '/products/household.svg' },
    { name: 'Washing Powder 1kg', sku: 'HSH-002', barcode: '6001134000233', category: 'Household', cost: 35.5, sell: 49.0, stock: 18, min: 6, unit: 'pack', img: '/products/household.svg' },
    { name: 'Toilet Paper 4-Pack', sku: 'HSH-003', barcode: '6001134000240', category: 'Household', cost: 22.0, sell: 32.0, stock: 26, min: 8, unit: 'pack', img: '/products/household.svg' },
    { name: 'Household Bleach 750ml', sku: 'HSH-004', barcode: '6001134000257', category: 'Household', cost: 16.0, sell: 24.0, stock: 4, min: 6, unit: 'bottle', img: '/products/household.svg' },
    { name: 'Household Candles 6-Pack', sku: 'HSH-005', barcode: '6001134000264', category: 'Household', cost: 19.0, sell: 28.0, stock: 30, min: 8, unit: 'pack', img: '/products/household.svg' },

    // Personal Care (4)
    { name: 'Bath Soap 175g', sku: 'PRS-001', barcode: '6001134000271', category: 'Personal Care', cost: 10.5, sell: 16.0, stock: 45, min: 10, unit: 'bar', img: '/products/personal.svg' },
    { name: 'Herbal Toothpaste 100ml', sku: 'PRS-002', barcode: '6001134000288', category: 'Personal Care', cost: 17.0, sell: 25.0, stock: 28, min: 8, unit: 'tube', img: '/products/personal.svg' },
    { name: 'Petroleum Jelly 250ml', sku: 'PRS-003', barcode: '6001134000295', category: 'Personal Care', cost: 20.0, sell: 29.0, stock: 24, min: 6, unit: 'jar', img: '/products/personal.svg' },
    { name: 'Roll-On Deodorant 50ml', sku: 'PRS-004', barcode: '6001134000301', category: 'Personal Care', cost: 23.5, sell: 34.0, stock: 19, min: 6, unit: 'bottle', img: '/products/personal.svg' },
  ];

  const createdProducts = [];
  for (const p of productSpecs) {
    const prod = await prisma.product.create({
      data: {
        name: p.name,
        sku: p.sku,
        barcode: p.barcode,
        categoryId: categoryMap[p.category],
        purchasePrice: p.cost,
        sellingPrice: p.sell,
        taxPercent: 15.0,
        currentStock: p.stock,
        minStock: p.min,
        unit: p.unit,
        imageUrl: p.img,
        isActive: true,
      },
    });
    createdProducts.push(prod);
  }

  // 5. 10 Customers
  const customerSpecs = [
    { name: 'Gogo Zanele Khumalo', phone: '+27 82 100 1001', email: 'zanele.k@example.co.za', address: '1422 Vilakazi St, Orlando West', type: CustomerType.CREDIT, limit: 1500, balance: 340, total: 2450 },
    { name: 'Bongani Sithole', phone: '+27 83 100 1002', email: 'bongani.s@example.co.za', address: '88 Mofokeng Rd, Diepkloof', type: CustomerType.REGULAR, limit: 800, balance: 120, total: 1890 },
    { name: 'Precious Mabena', phone: '+27 84 100 1003', email: 'precious.m@example.co.za', address: '19 Meadowlands Zone 3', type: CustomerType.CREDIT, limit: 2000, balance: 580, total: 3120 },
    { name: 'Tshepo Radebe', phone: '+27 72 100 1004', email: 'tshepo.r@example.co.za', address: '54 Pimville Zone 5', type: CustomerType.WHOLESALE, limit: 5000, balance: 950, total: 8400 },
    { name: 'Lindiwe Nkosi', phone: '+27 73 100 1005', email: 'lindiwe.n@example.co.za', address: '310 Dobsonville Ext 2', type: CustomerType.REGULAR, limit: 500, balance: 0, total: 1120 },
    { name: 'Kagiso Modise', phone: '+27 74 100 1006', email: 'kagiso.m@example.co.za', address: '712 Jabulani Central', type: CustomerType.CREDIT, limit: 1200, balance: 215, total: 1640 },
    { name: 'Nokuthula Zulu', phone: '+27 82 100 1007', email: 'nokuthula.z@example.co.za', address: '22 Zola North', type: CustomerType.REGULAR, limit: 600, balance: 0, total: 980 },
    { name: 'Mandla Zwane', phone: '+27 83 100 1008', email: 'mandla.z@example.co.za', address: '901 Chiawelo Ext 3', type: CustomerType.WHOLESALE, limit: 4000, balance: 420, total: 5230 },
    { name: 'Palesa Mthembu', phone: '+27 84 100 1009', email: 'palesa.m@example.co.za', address: '115 Protea Glen', type: CustomerType.REGULAR, limit: 500, balance: 0, total: 760 },
    { name: 'Siyabonga Gumede', phone: '+27 71 100 1010', email: 'siyabonga.g@example.co.za', address: '408 Rockville, Soweto', type: CustomerType.CREDIT, limit: 1000, balance: 150, total: 1380 },
  ];

  const createdCustomers = [];
  for (const c of customerSpecs) {
    const cust = await prisma.customer.create({
      data: {
        name: c.name,
        phone: c.phone,
        email: c.email,
        address: c.address,
        customerType: c.type,
        creditLimit: c.limit,
        outstandingBalance: c.balance,
        totalPurchases: c.total,
      },
    });
    createdCustomers.push(cust);
  }

  // 6. 5 Suppliers
  const supplierSpecs = [
    { name: 'Soweto Beverage Distributors', contact: 'Mpho Molefe', phone: '+27 11 492 1100', email: 'orders@sowetobev.co.za', address: 'Industria West, Johannesburg', balance: 4200 },
    { name: 'Gauteng Fresh Dairy & Eggs', contact: 'Riaan van Wyk', phone: '+27 11 492 2200', email: 'supply@gautengfresh.co.za', address: 'City Deep Market, Johannesburg', balance: 1850 },
    { name: 'Ubuntu Cash & Carry Wholesalers', contact: 'Dumisani Cele', phone: '+27 11 492 3300', email: 'sales@ubuntucashcarry.co.za', address: 'Aeroton Business Park', balance: 6500 },
    { name: 'Mzansi Bakery & Milling', contact: 'Grace Nhlapo', phone: '+27 11 492 4400', email: 'dispatch@mzansimilling.co.za', address: 'Booysens Reserve, JHB', balance: 0 },
    { name: 'Kasi Hygiene & Home Supplies', contact: 'Victor Masuku', phone: '+27 11 492 5500', email: 'accounts@kasihome.co.za', address: 'Crown Mines, Johannesburg', balance: 1200 },
  ];

  const createdSuppliers = [];
  for (const s of supplierSpecs) {
    const sup = await prisma.supplier.create({
      data: {
        name: s.name,
        contactPerson: s.contact,
        phone: s.phone,
        email: s.email,
        address: s.address,
        outstandingBalance: s.balance,
      },
    });
    createdSuppliers.push(sup);
  }

  // Seed initial supplier purchases & payments
  const now = new Date();
  for (let i = 0; i < 5; i++) {
    const supplier = createdSuppliers[i];
    const prodA = createdProducts[i * 4];
    const prodB = createdProducts[i * 4 + 1];
    const qtyA = 20;
    const qtyB = 15;
    const costA = Number(prodA.purchasePrice);
    const costB = Number(prodB.purchasePrice);
    const total = roundMoney(qtyA * costA + qtyB * costB);
    const paid = i === 3 ? total : roundMoney(total * 0.6);

    const purchaseDate = new Date(now.getTime() - (12 - i * 2) * 24 * 60 * 60 * 1000);
    await prisma.supplierPurchase.create({
      data: {
        referenceNumber: `PO-2026-00${i + 1}`,
        supplierId: supplier.id,
        recordedById: i % 2 === 0 ? admin.id : manager.id,
        totalAmount: total,
        amountPaid: paid,
        notes: 'Demo stock replenishment order',
        purchaseDate,
        items: {
          create: [
            {
              productId: prodA.id,
              quantity: qtyA,
              unitCost: costA,
              lineTotal: roundMoney(qtyA * costA),
            },
            {
              productId: prodB.id,
              quantity: qtyB,
              unitCost: costB,
              lineTotal: roundMoney(qtyB * costB),
            },
          ],
        },
      },
    });

    await prisma.inventoryMovement.createMany({
      data: [
        {
          productId: prodA.id,
          employeeId: admin.id,
          type: 'STOCK_IN',
          quantityChange: qtyA,
          previousStock: Math.max(0, prodA.currentStock - qtyA),
          newStock: prodA.currentStock,
          referenceId: `PO-2026-00${i + 1}`,
          reason: `Restock from ${supplier.name}`,
          createdAt: purchaseDate,
        },
        {
          productId: prodB.id,
          employeeId: manager.id,
          type: 'STOCK_IN',
          quantityChange: qtyB,
          previousStock: Math.max(0, prodB.currentStock - qtyB),
          newStock: prodB.currentStock,
          referenceId: `PO-2026-00${i + 1}`,
          reason: `Restock from ${supplier.name}`,
          createdAt: purchaseDate,
        },
      ],
    });
  }

  // 7. 50 Sample Transactions across last 28 days (with 8 transactions today)
  const paymentMethods: PaymentMethod[] = [
    PaymentMethod.CASH,
    PaymentMethod.CARD_SIMULATED,
    PaymentMethod.UPI_SIMULATED,
    PaymentMethod.CASH,
    PaymentMethod.CARD_SIMULATED,
    PaymentMethod.CUSTOMER_CREDIT,
  ];

  for (let idx = 0; idx < 50; idx++) {
    const isToday = idx >= 42; // last 8 transactions are from today
    const daysAgo = isToday ? 0 : Math.floor(((42 - idx) / 42) * 27) + 1;
    const txDate = new Date(now);
    txDate.setDate(now.getDate() - daysAgo);
    txDate.setHours(8 + (idx % 10), (idx * 17) % 59, (idx * 23) % 59, 0);
    if (txDate > now) {
      txDate.setTime(now.getTime() - (50 - idx) * 12 * 60 * 1000);
    }

    const itemCount = (idx % 4) + 1;
    const selectedItems = [];
    for (let j = 0; j < itemCount; j++) {
      const prod = createdProducts[(idx * 3 + j * 5) % createdProducts.length];
      selectedItems.push({
        productId: prod.id,
        productName: prod.name,
        sku: prod.sku,
        quantity: ((idx + j) % 3) + 1,
        unitPrice: Number(prod.sellingPrice),
        costPrice: Number(prod.purchasePrice),
        taxPercent: Number(prod.taxPercent),
        discountAmount: idx % 7 === 0 && j === 0 ? 2.0 : 0,
      });
    }

    const totals = calculateTransactionTotals({
      items: selectedItems,
      cartDiscountType: idx % 9 === 0 ? 'PERCENT' : 'NONE',
      cartDiscountValue: idx % 9 === 0 ? 5 : 0,
      taxInclusive: false,
    });

    const paymentMethod = paymentMethods[idx % paymentMethods.length];
    const customer =
      paymentMethod === PaymentMethod.CUSTOMER_CREDIT || idx % 2 === 0
        ? createdCustomers[idx % createdCustomers.length]
        : null;
    const txCashier = idx % 3 === 0 ? manager : idx % 7 === 0 ? admin : cashier;

    const amountReceived =
      paymentMethod === PaymentMethod.CASH
        ? Math.ceil(totals.totalAmount / 10) * 10
        : totals.totalAmount;
    const changeGiven =
      paymentMethod === PaymentMethod.CASH
        ? roundMoney(Math.max(0, amountReceived - totals.totalAmount))
        : 0;

    const receiptNum = `NX7-${String(1001 + idx)}`;
    const status = idx === 18 ? TransactionStatus.REFUNDED : TransactionStatus.COMPLETED;

    const createdTx = await prisma.transaction.create({
      data: {
        receiptNumber: receiptNum,
        idempotencyKey: `seed-tx-${1001 + idx}`,
        cashierId: txCashier.id,
        customerId: customer?.id ?? null,
        subtotal: totals.subtotal,
        discountAmount: totals.discountAmount,
        cartDiscountType: idx % 9 === 0 ? 'PERCENT' : 'NONE',
        cartDiscountValue: idx % 9 === 0 ? 5 : 0,
        taxAmount: totals.taxAmount,
        totalAmount: totals.totalAmount,
        estimatedCost: totals.estimatedCost,
        paymentMethod,
        amountReceived,
        changeGiven,
        status,
        refundedById: status === TransactionStatus.REFUNDED ? admin.id : null,
        refundReason: status === TransactionStatus.REFUNDED ? 'Customer returned damaged item' : null,
        refundedAt: status === TransactionStatus.REFUNDED ? txDate : null,
        createdAt: txDate,
        items: {
          create: totals.items.map((item) => ({
            productId: item.productId,
            productName: item.productName,
            sku: item.sku,
            quantity: item.quantity,
            unitPrice: item.unitPrice,
            costPrice: item.costPrice,
            discountAmount: item.discountAmount,
            taxPercent: item.taxPercent,
            taxAmount: item.taxAmount,
            lineTotal: item.lineTotal,
          })),
        },
      },
    });

    if (idx >= 44) {
      // Log recent inventory movements for dashboard visibility
      const firstItem = totals.items[0];
      const prod = createdProducts.find((p) => p.id === firstItem.productId)!;
      await prisma.inventoryMovement.create({
        data: {
          productId: firstItem.productId,
          employeeId: txCashier.id,
          type: 'SALE',
          quantityChange: -firstItem.quantity,
          previousStock: prod.currentStock + firstItem.quantity,
          newStock: prod.currentStock,
          referenceId: createdTx.receiptNumber,
          reason: `POS Sale ${createdTx.receiptNumber}`,
          createdAt: txDate,
        },
      });
    }
  }

  // Initial audit log
  await prisma.auditLog.create({
    data: {
      employeeId: admin.id,
      action: 'DEMO_SEED',
      entity: 'System',
      details: 'Initialized SMART RETAIL DEMO STORE with 30 products, 10 customers, 5 suppliers, 3 employees, and 50 transactions.',
    },
  });
}
