import { Router, Response, NextFunction } from 'express';
import { prisma } from '../lib/prisma';
import { authenticate, authorize, AuthenticatedRequest } from '../middleware/auth';
import { roundMoney } from '../utils/calculations';

const router = Router();

router.get(
  '/',
  authenticate,
  authorize('ADMIN'),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const { startDate, endDate } = req.query as { startDate?: string; endDate?: string };

      const now = new Date();
      const end = endDate ? new Date(`${endDate}T23:59:59.999Z`) : now;
      const defaultStart = new Date(now);
      defaultStart.setDate(now.getDate() - 29);
      defaultStart.setHours(0, 0, 0, 0);
      const start = startDate ? new Date(`${startDate}T00:00:00.000Z`) : defaultStart;

      const todayStart = new Date(now);
      todayStart.setHours(0, 0, 0, 0);

      const [
        todayTx,
        rangeTx,
        totalProducts,
        totalCustomers,
        allActiveProducts,
        recentTransactions,
        recentMovements,
      ] = await Promise.all([
        prisma.transaction.findMany({
          where: { status: 'COMPLETED', createdAt: { gte: todayStart } },
          select: { totalAmount: true, taxAmount: true, estimatedCost: true },
        }),
        prisma.transaction.findMany({
          where: {
            status: 'COMPLETED',
            createdAt: { gte: start, lte: end },
          },
          include: { items: true },
          orderBy: { createdAt: 'asc' },
        }),
        prisma.product.count({ where: { isActive: true } }),
        prisma.customer.count(),
        prisma.product.findMany({
          where: { isActive: true },
          include: { category: { select: { name: true, color: true } } },
          orderBy: { currentStock: 'asc' },
        }),
        prisma.transaction.findMany({
          take: 8,
          orderBy: { createdAt: 'desc' },
          include: {
            cashier: { select: { name: true, employeeCode: true } },
            customer: { select: { name: true } },
          },
        }),
        prisma.inventoryMovement.findMany({
          take: 10,
          orderBy: { createdAt: 'desc' },
          include: {
            product: { select: { name: true, sku: true } },
            employee: { select: { name: true } },
          },
        }),
      ]);

      const todaysSales = roundMoney(
        todayTx.reduce((sum, tx) => sum + Number(tx.totalAmount), 0)
      );
      const todaysProfit = roundMoney(
        todayTx.reduce(
          (sum, tx) => sum + (Number(tx.totalAmount) - Number(tx.taxAmount) - Number(tx.estimatedCost)),
          0
        )
      );

      const lowStockProducts = allActiveProducts.filter((p) => p.currentStock <= p.minStock);

      // Daily sales map
      const dailyMap = new Map<string, { date: string; sales: number; profit: number; count: number }>();
      const weeklyMap = new Map<string, { week: string; sales: number; count: number }>();
      const monthlyMap = new Map<string, { month: string; revenue: number; count: number }>();
      const paymentMap = new Map<string, { method: string; amount: number; count: number }>();
      const productPerfMap = new Map<
        string,
        { productId: string; name: string; sku: string; qtySold: number; revenue: number }
      >();

      let rangeSales = 0;
      let rangeProfit = 0;

      for (const tx of rangeTx) {
        const total = Number(tx.totalAmount);
        const profit = Number(tx.totalAmount) - Number(tx.taxAmount) - Number(tx.estimatedCost);
        rangeSales = roundMoney(rangeSales + total);
        rangeProfit = roundMoney(rangeProfit + profit);

        const d = new Date(tx.createdAt);
        const dayKey = d.toISOString().slice(0, 10);
        const dayEntry = dailyMap.get(dayKey) || { date: dayKey, sales: 0, profit: 0, count: 0 };
        dayEntry.sales = roundMoney(dayEntry.sales + total);
        dayEntry.profit = roundMoney(dayEntry.profit + profit);
        dayEntry.count += 1;
        dailyMap.set(dayKey, dayEntry);

        // Week label (Monday of week)
        const weekStart = new Date(d);
        const dayOfWeek = weekStart.getDay();
        const diff = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
        weekStart.setDate(weekStart.getDate() + diff);
        const weekKey = weekStart.toISOString().slice(0, 10);
        const weekEntry = weeklyMap.get(weekKey) || { week: weekKey, sales: 0, count: 0 };
        weekEntry.sales = roundMoney(weekEntry.sales + total);
        weekEntry.count += 1;
        weeklyMap.set(weekKey, weekEntry);

        // Month label
        const monthKey = dayKey.slice(0, 7);
        const monthEntry = monthlyMap.get(monthKey) || { month: monthKey, revenue: 0, count: 0 };
        monthEntry.revenue = roundMoney(monthEntry.revenue + total);
        monthEntry.count += 1;
        monthlyMap.set(monthKey, monthEntry);

        // Payment breakdown
        const pmEntry = paymentMap.get(tx.paymentMethod) || {
          method: tx.paymentMethod,
          amount: 0,
          count: 0,
        };
        pmEntry.amount = roundMoney(pmEntry.amount + total);
        pmEntry.count += 1;
        paymentMap.set(tx.paymentMethod, pmEntry);

        // Product performance
        for (const item of tx.items) {
          const pEntry = productPerfMap.get(item.productId) || {
            productId: item.productId,
            name: item.productName,
            sku: item.sku,
            qtySold: 0,
            revenue: 0,
          };
          pEntry.qtySold += item.quantity;
          pEntry.revenue = roundMoney(pEntry.revenue + Number(item.lineTotal));
          productPerfMap.set(item.productId, pEntry);
        }
      }

      const topSellingProducts = Array.from(productPerfMap.values())
        .sort((a, b) => b.qtySold - a.qtySold)
        .slice(0, 6);

      res.json({
        success: true,
        data: {
          summary: {
            todaysSales,
            todaysProfit,
            totalTransactions: rangeTx.length,
            rangeSales,
            rangeProfit,
            totalProducts,
            totalCustomers,
            lowStockProducts: lowStockProducts.length,
          },
          charts: {
            dailySales: Array.from(dailyMap.values()).slice(-14),
            weeklySales: Array.from(weeklyMap.values()).slice(-8),
            monthlyRevenue: Array.from(monthlyMap.values()).slice(-6),
            topSellingProducts,
            paymentMethodBreakdown: Array.from(paymentMap.values()),
          },
          lists: {
            recentTransactions,
            lowStockAlerts: lowStockProducts.slice(0, 10),
            bestSellingProducts: topSellingProducts.slice(0, 5),
            recentInventoryActivity: recentMovements,
          },
        },
      });
    } catch (err) {
      next(err);
    }
  }
);

export default router;
