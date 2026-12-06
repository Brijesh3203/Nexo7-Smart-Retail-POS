import { Router, Response, NextFunction } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { authenticate, authorize, AppError } from '../middleware/auth';
import { validateBody } from '../middleware/validate';

const router = Router();

const categorySchema = z.object({
  name: z.string().min(2).max(60),
  description: z.string().max(200).optional().nullable(),
  color: z.string().regex(/^#[0-9A-Fa-f]{6}$/).optional(),
});

router.get('/', authenticate, async (_req, res: Response, next: NextFunction) => {
  try {
    const categories = await prisma.category.findMany({
      include: { _count: { select: { products: { where: { isActive: true } } } } },
      orderBy: { name: 'asc' },
    });
    res.json({ success: true, data: categories });
  } catch (err) {
    next(err);
  }
});

router.post(
  '/',
  authenticate,
  authorize('ADMIN', 'MANAGER'),
  validateBody(categorySchema),
  async (req, res: Response, next: NextFunction) => {
    try {
      const category = await prisma.category.create({ data: req.body });
      res.status(201).json({ success: true, data: category });
    } catch (err) {
      next(err);
    }
  }
);

router.put(
  '/:id',
  authenticate,
  authorize('ADMIN', 'MANAGER'),
  validateBody(categorySchema.partial()),
  async (req, res: Response, next: NextFunction) => {
    try {
      const category = await prisma.category.update({
        where: { id: String(req.params.id) },
        data: req.body,
      });
      res.json({ success: true, data: category });
    } catch (err) {
      next(err);
    }
  }
);

router.delete(
  '/:id',
  authenticate,
  authorize('ADMIN', 'MANAGER'),
  async (req, res: Response, next: NextFunction) => {
    try {
      const count = await prisma.product.count({
        where: { categoryId: String(req.params.id), isActive: true },
      });
      if (count > 0) {
        throw new AppError(
          'Cannot delete category while active products are assigned to it.',
          400,
          'CATEGORY_IN_USE'
        );
      }
      await prisma.category.delete({ where: { id: String(req.params.id) } });
      res.json({ success: true, message: 'Category deleted.' });
    } catch (err) {
      next(err);
    }
  }
);

export default router;
