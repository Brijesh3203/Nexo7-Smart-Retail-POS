import { Router, Response, NextFunction } from 'express';
import { prisma } from '../lib/prisma';
import { authenticate, authorize, AppError } from '../middleware/auth';
import { roundMoney } from '../utils/calculations';

const router = Router();

function toCsv(headers: string[], rows: (string | number | null | undefined)[][]): string {
  const escape = (val: string | number | null | undefined) => {
    const str = String(val ?? '');
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  return [headers.map(escape).join(','), ...rows.map((r) => r.map(escape).join(','))].join('\n');
}

router.get('/', authenticate, authorize('ADMIN', 'MANAGER'), async (req, res: Response, next: NextFunction) => {
  try {
    const {
      type = 'daily_sales',
      startDate,
      endDate,
      search = '',
      format = 'json',
    } = req.query as {
      type?: string;
      startDate?: string;
      endDate?: string;
      search?: string;
      format?: 'json' | 'csv';
    };

    const now = new Date();
    const end = endDate ? new Date(`${endDate}T23:59:59.999Z`) : now;
    const defaultStart = new Date(now);
    defaultStart.setDate(now.getDate() - 29);
    defaultStart.setHours(0, 0, 0, 0);
    const start = startDate ? new Date(`${startDate}T00:00:00.000Z`) : defaultStart;

    let columns: string[] = [];
    let rows: Record<string, string | number>[] = [];

    if (type === 'daily_sales' || type === 'weekly_sales' || type === 'monthly_sales') {
      const txs = await prisma.transaction.findMany({
        where: { status: 'COMPLETED', createdAt: { gte: start, lte: end } },
        orderBy: { createdAt: 'asc' },
      });

      const buckets = new Map<
        string,
        { period: string; transactions: number; subtotal: number; discount: number; tax: number; total: number; estProfit: number }
      >();

      for (const tx of txs) {
        const d = new Date(tx.createdAt);
        let key = d.toISOString().slice(0, 10);
        if (type === 'weekly_sales') {
          const w = new Date(d);
          const diff = w.getDay() === 0 ? -6 : 1 - w.getDay();
          w.setDate(w.getDate() + diff);
          key = `Week of ${w.toISOString().slice(0, 10)}`;
        } else if (type === 'monthly_sales') {
          key = key.slice(0, 7);
        }

        const b = buckets.get(key) || {
          period: key,
          transactions: 0,
          subtotal: 0,
          discount: 0,
          tax: 0,
          total: 0,
          estProfit: 0,
        };
        b.transactions += 1;
        b.subtotal = roundMoney(b.subtotal + Number(tx.subtotal));
        b.discount = roundMoney(b.discount + Number(tx.discountAmount));
        b.tax = roundMoney(b.tax + Number(tx.taxAmount));
        b.total = roundMoney(b.total + Number(tx.totalAmount));
        b.estProfit = roundMoney(
          b.estProfit + (Number(tx.totalAmount) - Number(tx.taxAmount) - Number(tx.estimatedCost))
        );
        buckets.set(key, b);
      }

      columns = ['Period', 'Transactions', 'Subtotal', 'Discount', 'Tax', 'Total Sales', 'Est. Profit'];
      rows = Array.from(buckets.values()).map((b) => ({
        Period: b.period,
        Transactions: b.transactions,
        Subtotal: b.subtotal,
        Discount: b.discount,
        Tax: b.tax,
        'Total Sales': b.total,
        'Est. Profit': b.estProfit,
      }));
    } else if (type === 'product_performance') {
      const items = await prisma.transactionItem.findMany({
        where: {
          transaction: { status: 'COMPLETED', createdAt: { gte: start, lte: end } },
        },
        include: { product: { include: { category: true } } },
      });
      const map = new Map<
        string,
        { sku: string; name: string; category: string; qtySold: number; revenue: number; estCost: number }
      >();
      for (const item of items) {
        const cur = map.get(item.productId) || {
          sku: item.sku,
          name: item.productName,
          category: item.product?.category?.name ?? 'General',
          qtySold: 0,
          revenue: 0,
          estCost: 0,
        };
        cur.qtySold += item.quantity;
        cur.revenue = roundMoney(cur.revenue + Number(item.lineTotal));
        cur.estCost = roundMoney(cur.estCost + Number(item.costPrice) * item.quantity);
        map.set(item.productId, cur);
      }
      columns = ['SKU', 'Product', 'Category', 'Units Sold', 'Revenue', 'Est. Cost', 'Est. Profit'];
      rows = Array.from(map.values())
        .sort((a, b) => b.revenue - a.revenue)
        .map((p) => ({
          SKU: p.sku,
          Product: p.name,
          Category: p.category,
          'Units Sold': p.qtySold,
          Revenue: p.revenue,
          'Est. Cost': p.estCost,
          'Est. Profit': roundMoney(p.revenue - p.estCost),
        }));
    } else if (type === 'category_performance') {
      const items = await prisma.transactionItem.findMany({
        where: {
          transaction: { status: 'COMPLETED', createdAt: { gte: start, lte: end } },
        },
        include: { product: { include: { category: true } } },
      });
      const map = new Map<string, { category: string; units: number; revenue: number }>();
      for (const item of items) {
        const catName = item.product?.category?.name ?? 'Uncategorized';
        const cur = map.get(catName) || { category: catName, units: 0, revenue: 0 };
        cur.units += item.quantity;
        cur.revenue = roundMoney(cur.revenue + Number(item.lineTotal));
        map.set(catName, cur);
      }
      columns = ['Category', 'Units Sold', 'Total Revenue'];
      rows = Array.from(map.values())
        .sort((a, b) => b.revenue - a.revenue)
        .map((c) => ({
          Category: c.category,
          'Units Sold': c.units,
          'Total Revenue': c.revenue,
        }));
    } else if (type === 'cashier_performance') {
      const txs = await prisma.transaction.findMany({
        where: { status: 'COMPLETED', createdAt: { gte: start, lte: end } },
        include: { cashier: { select: { employeeCode: true, name: true, role: true } } },
      });
      const map = new Map<string, { code: string; name: string; role: string; count: number; total: number }>();
      for (const tx of txs) {
        const cur = map.get(tx.cashierId) || {
          code: tx.cashier.employeeCode,
          name: tx.cashier.name,
          role: tx.cashier.role,
          count: 0,
          total: 0,
        };
        cur.count += 1;
        cur.total = roundMoney(cur.total + Number(tx.totalAmount));
        map.set(tx.cashierId, cur);
      }
      columns = ['Employee Code', 'Staff Name', 'Role', 'Transactions', 'Total Sales', 'Avg Basket'];
      rows = Array.from(map.values()).map((c) => ({
        'Employee Code': c.code,
        'Staff Name': c.name,
        Role: c.role,
        Transactions: c.count,
        'Total Sales': c.total,
        'Avg Basket': roundMoney(c.total / Math.max(1, c.count)),
      }));
    } else if (type === 'payment_methods') {
      const txs = await prisma.transaction.findMany({
        where: { status: 'COMPLETED', createdAt: { gte: start, lte: end } },
      });
      const map = new Map<string, { method: string; count: number; amount: number }>();
      for (const tx of txs) {
        const cur = map.get(tx.paymentMethod) || { method: tx.paymentMethod, count: 0, amount: 0 };
        cur.count += 1;
        cur.amount = roundMoney(cur.amount + Number(tx.totalAmount));
        map.set(tx.paymentMethod, cur);
      }
      columns = ['Payment Method', 'Transactions', 'Total Amount'];
      rows = Array.from(map.values()).map((m) => ({
        'Payment Method': m.method,
        Transactions: m.count,
        'Total Amount': m.amount,
      }));
    } else if (type === 'inventory_valuation' || type === 'low_stock') {
      const products = await prisma.product.findMany({
        where: { isActive: true },
        include: { category: true },
        orderBy: { name: 'asc' },
      });
      const filtered =
        type === 'low_stock' ? products.filter((p) => p.currentStock <= p.minStock) : products;
      columns = ['SKU', 'Product', 'Category', 'Stock', 'Min Stock', 'Cost Price', 'Sell Price', 'Cost Valuation', 'Retail Valuation'];
      rows = filtered.map((p) => ({
        SKU: p.sku,
        Product: p.name,
        Category: p.category.name,
        Stock: p.currentStock,
        'Min Stock': p.minStock,
        'Cost Price': Number(p.purchasePrice),
        'Sell Price': Number(p.sellingPrice),
        'Cost Valuation': roundMoney(p.currentStock * Number(p.purchasePrice)),
        'Retail Valuation': roundMoney(p.currentStock * Number(p.sellingPrice)),
      }));
    } else if (type === 'customer_credit') {
      const customers = await prisma.customer.findMany({
        orderBy: { outstandingBalance: 'desc' },
      });
      columns = ['Customer', 'Phone', 'Type', 'Credit Limit', 'Outstanding Balance', 'Available Credit', 'Total Purchases'];
      rows = customers.map((c) => ({
        Customer: c.name,
        Phone: c.phone,
        Type: c.customerType,
        'Credit Limit': Number(c.creditLimit),
        'Outstanding Balance': Number(c.outstandingBalance),
        'Available Credit': roundMoney(Math.max(0, Number(c.creditLimit) - Number(c.outstandingBalance))),
        'Total Purchases': Number(c.totalPurchases),
      }));
    } else {
      throw new AppError(`Unknown report type: ${type}`, 400);
    }

    if (search.trim()) {
      const q = search.toLowerCase();
      rows = rows.filter((r) =>
        Object.values(r).some((v) => String(v).toLowerCase().includes(q))
      );
    }

    if (format === 'csv') {
      const csvString = toCsv(
        columns,
        rows.map((r) => columns.map((col) => r[col]))
      );
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="nexo7-${type}.csv"`);
      res.send(csvString);
      return;
    }

    res.json({ success: true, data: { type, columns, rows } });
  } catch (err) {
    next(err);
  }
});

export default router;
