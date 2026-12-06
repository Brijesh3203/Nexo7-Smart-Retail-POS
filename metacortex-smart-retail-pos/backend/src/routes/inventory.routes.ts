import { Router, Response, NextFunction } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { authenticate, authorize, AuthenticatedRequest, AppError } from '../middleware/auth';
import { validateBody } from '../middleware/validate';
import { createAuditLog } from '../utils/security';
import { roundMoney } from '../utils/calculations';

const router = Router();

const adjustSchema = z.object({
  productId: z.string().uuid(),
  type: z.enum(['STOCK_IN', 'STOCK_OUT', 'ADJUSTMENT']),
  quantity: z.coerce.number().int(),
  reason: z.string().min(2).max(240),
  authorizeNegativeStock: z.boolean().optional(),
});

router.get(
  '/movements',
  authenticate,
  authorize('ADMIN', 'MANAGER'),
  async (req, res: Response, next: NextFunction) => {
    try {
      const { productId, type, limit } = req.query as {
        productId?: string;
        type?: string;
        limit?: string;
      };

      const movements = await prisma.inventoryMovement.findMany({
        where: {
          ...(productId ? { productId } : {}),
          ...(type ? { type: type as never } : {}),
        },
        include: {
          product: { select: { name: true, sku: true, unit: true } },
          employee: { select: { name: true, employeeCode: true } },
        },
        orderBy: { createdAt: 'desc' },
        take: Math.min(parseInt(limit || '100', 10), 500),
      });

      res.json({ success: true, data: movements });
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/valuation',
  authenticate,
  authorize('ADMIN', 'MANAGER'),
  async (_req, res: Response, next: NextFunction) => {
    try {
      const products = await prisma.product.findMany({
        where: { isActive: true },
        include: { category: { select: { name: true } } },
        orderBy: { name: 'asc' },
      });

      let totalUnits = 0;
      let totalCostValue = 0;
      let totalRetailValue = 0;
      let lowStockCount = 0;
      let outOfStockCount = 0;

      const items = products.map((p) => {
        const qty = p.currentStock;
        const costVal = roundMoney(qty * Number(p.purchasePrice));
        const retailVal = roundMoney(qty * Number(p.sellingPrice));
        totalUnits += qty;
        totalCostValue = roundMoney(totalCostValue + costVal);
        totalRetailValue = roundMoney(totalRetailValue + retailVal);
        if (qty <= 0) outOfStockCount += 1;
        if (qty <= p.minStock) lowStockCount += 1;

        return {
          id: p.id,
          name: p.name,
          sku: p.sku,
          category: p.category?.name ?? 'Uncategorized',
          currentStock: qty,
          minStock: p.minStock,
          unit: p.unit,
          purchasePrice: Number(p.purchasePrice),
          sellingPrice: Number(p.sellingPrice),
          costValue: costVal,
          retailValue: retailVal,
          potentialProfit: roundMoney(retailVal - costVal),
        };
      });

      res.json({
        success: true,
        data: {
          summary: {
            totalSkus: products.length,
            totalUnits,
            totalCostValue,
            totalRetailValue,
            potentialProfit: roundMoney(totalRetailValue - totalCostValue),
            lowStockCount,
            outOfStockCount,
          },
          items,
        },
      });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/adjust',
  authenticate,
  authorize('ADMIN', 'MANAGER'),
  validateBody(adjustSchema),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const { productId, type, quantity, reason, authorizeNegativeStock } =
        req.body as z.infer<typeof adjustSchema>;

      if (type !== 'ADJUSTMENT' && quantity <= 0) {
        throw new AppError('Quantity must be a positive integer for Stock In/Out.', 400);
      }

      const settings = await prisma.storeSettings.findUnique({ where: { id: 1 } });
      const canGoNegative =
        Boolean(settings?.allowNegativeStock) ||
        (Boolean(authorizeNegativeStock) && req.user!.role === 'ADMIN');

      const result = await prisma.$transaction(async (tx) => {
        const product = await tx.product.findUnique({ where: { id: productId } });
        if (!product) {
          throw new AppError('Product not found.', 404, 'NOT_FOUND');
        }

        const previousStock = product.currentStock;
        let quantityChange = quantity;
        if (type === 'STOCK_OUT') {
          quantityChange = -Math.abs(quantity);
        } else if (type === 'STOCK_IN') {
          quantityChange = Math.abs(quantity);
        }

        const newStock = previousStock + quantityChange;
        if (newStock < 0 && !canGoNegative) {
          throw new AppError(
            `Insufficient stock for ${product.name}. Available: ${previousStock}, requested change: ${quantityChange}.`,
            400,
            'NEGATIVE_STOCK_PREVENTED'
          );
        }

        const updatedProduct = await tx.product.update({
          where: { id: productId },
          data: { currentStock: newStock },
          include: { category: true },
        });

        const movement = await tx.inventoryMovement.create({
          data: {
            productId,
            employeeId: req.user!.sub,
            type,
            quantityChange,
            previousStock,
            newStock,
            reason,
          },
        });

        return { updatedProduct, movement };
      });

      await createAuditLog({
        employeeId: req.user!.sub,
        action: 'STOCK_ADJUST',
        entity: 'Product',
        entityId: productId,
        details: { type, quantity, reason, newStock: result.updatedProduct.currentStock },
      });

      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  }
);

export default router;
