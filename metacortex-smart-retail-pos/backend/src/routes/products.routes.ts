import { Router, Response, NextFunction } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { authenticate, authorize, AuthenticatedRequest, AppError } from '../middleware/auth';
import { validateBody } from '../middleware/validate';
import { createAuditLog } from '../utils/security';

const router = Router();

const productSchema = z.object({
  name: z.string().min(2).max(120),
  sku: z.string().min(2).max(40),
  barcode: z.string().max(64).optional().nullable(),
  categoryId: z.string().uuid(),
  purchasePrice: z.coerce.number().min(0),
  sellingPrice: z.coerce.number().positive(),
  taxPercent: z.coerce.number().min(0).max(100).default(15),
  currentStock: z.coerce.number().int().min(0).default(0),
  minStock: z.coerce.number().int().min(0).default(5),
  unit: z.string().min(1).max(24).default('pcs'),
  imageUrl: z.string().max(300).optional().nullable(),
  isActive: z.boolean().optional(),
});

router.get('/', authenticate, async (req, res: Response, next: NextFunction) => {
  try {
    const { search, categoryId, lowStockOnly, includeInactive } = req.query as {
      search?: string;
      categoryId?: string;
      lowStockOnly?: string;
      includeInactive?: string;
    };

    const products = await prisma.product.findMany({
      where: {
        ...(includeInactive === 'true' ? {} : { isActive: true }),
        ...(categoryId ? { categoryId } : {}),
        ...(search
          ? {
              OR: [
                { name: { contains: search, mode: 'insensitive' } },
                { sku: { contains: search, mode: 'insensitive' } },
                { barcode: { contains: search, mode: 'insensitive' } },
              ],
            }
          : {}),
      },
      include: { category: true },
      orderBy: { name: 'asc' },
    });

    const filtered =
      lowStockOnly === 'true'
        ? products.filter((p) => p.currentStock <= p.minStock)
        : products;

    res.json({ success: true, data: filtered });
  } catch (err) {
    next(err);
  }
});

router.get('/:id', authenticate, async (req, res: Response, next: NextFunction) => {
  try {
    const product = await prisma.product.findUnique({
      where: { id: String(req.params.id) },
      include: {
        category: true,
        inventoryMovements: {
          take: 20,
          orderBy: { createdAt: 'desc' },
          include: { employee: { select: { name: true } } },
        },
      },
    });
    if (!product) {
      throw new AppError('Product not found.', 404, 'NOT_FOUND');
    }
    res.json({ success: true, data: product });
  } catch (err) {
    next(err);
  }
});

router.post(
  '/',
  authenticate,
  authorize('ADMIN', 'MANAGER'),
  validateBody(productSchema),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const data = req.body as z.infer<typeof productSchema>;
      const created = await prisma.$transaction(async (tx) => {
        const product = await tx.product.create({
          data: {
            ...data,
            sku: data.sku.toUpperCase(),
            barcode: data.barcode || null,
            imageUrl: data.imageUrl || '/products/grocery.svg',
          },
          include: { category: true },
        });

        if (product.currentStock > 0) {
          await tx.inventoryMovement.create({
            data: {
              productId: product.id,
              employeeId: req.user!.sub,
              type: 'STOCK_IN',
              quantityChange: product.currentStock,
              previousStock: 0,
              newStock: product.currentStock,
              reason: 'Initial opening stock on product creation',
            },
          });
        }
        return product;
      });

      await createAuditLog({
        employeeId: req.user!.sub,
        action: 'PRODUCT_CREATED',
        entity: 'Product',
        entityId: created.id,
        details: { sku: created.sku, name: created.name },
      });

      res.status(201).json({ success: true, data: created });
    } catch (err) {
      next(err);
    }
  }
);

router.put(
  '/:id',
  authenticate,
  authorize('ADMIN', 'MANAGER'),
  validateBody(productSchema.partial()),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const data = req.body as Partial<z.infer<typeof productSchema>>;
      const updated = await prisma.product.update({
        where: { id: String(req.params.id) },
        data: {
          ...data,
          ...(data.sku ? { sku: data.sku.toUpperCase() } : {}),
        },
        include: { category: true },
      });

      await createAuditLog({
        employeeId: req.user!.sub,
        action: 'PRODUCT_UPDATED',
        entity: 'Product',
        entityId: updated.id,
        details: { sku: updated.sku, name: updated.name },
      });

      res.json({ success: true, data: updated });
    } catch (err) {
      next(err);
    }
  }
);

router.delete(
  '/:id',
  authenticate,
  authorize('ADMIN', 'MANAGER'),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const id = String(req.params.id);
      const txCount = await prisma.transactionItem.count({ where: { productId: id } });

      if (txCount > 0) {
        await prisma.product.update({
          where: { id },
          data: { isActive: false },
        });
      } else {
        await prisma.inventoryMovement.deleteMany({ where: { productId: id } });
        await prisma.product.delete({ where: { id } });
      }

      await createAuditLog({
        employeeId: req.user!.sub,
        action: 'PRODUCT_DELETED',
        entity: 'Product',
        entityId: id,
        details: { archivedInsteadOfHardDelete: txCount > 0 },
      });

      res.json({
        success: true,
        message: txCount > 0 ? 'Product archived (has historical sales).' : 'Product deleted.',
      });
    } catch (err) {
      next(err);
    }
  }
);

export default router;
