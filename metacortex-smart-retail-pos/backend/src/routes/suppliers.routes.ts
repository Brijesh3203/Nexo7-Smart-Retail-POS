import { Router, Response, NextFunction } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { authenticate, authorize, AuthenticatedRequest, AppError } from '../middleware/auth';
import { validateBody } from '../middleware/validate';
import { roundMoney } from '../utils/calculations';
import { createAuditLog } from '../utils/security';

const router = Router();

const supplierSchema = z.object({
  name: z.string().min(2).max(120),
  contactPerson: z.string().min(2).max(100),
  phone: z.string().min(6).max(30),
  email: z.string().email().optional().nullable().or(z.literal('')),
  address: z.string().max(240).optional().nullable(),
});

const purchaseSchema = z.object({
  referenceNumber: z.string().min(2).max(60).optional(),
  amountPaid: z.coerce.number().min(0).default(0),
  notes: z.string().max(240).optional(),
  items: z
    .array(
      z.object({
        productId: z.string().uuid(),
        quantity: z.coerce.number().int().positive(),
        unitCost: z.coerce.number().positive(),
      })
    )
    .min(1),
});

const supplierPaymentSchema = z.object({
  amount: z.coerce.number().positive(),
  paymentMethod: z.enum(['CASH', 'EFT_SIMULATED', 'CARD_SIMULATED']).default('CASH'),
  reference: z.string().max(100).optional(),
});

router.get('/', authenticate, authorize('ADMIN', 'MANAGER'), async (req, res: Response, next: NextFunction) => {
  try {
    const { search } = req.query as { search?: string };
    const suppliers = await prisma.supplier.findMany({
      where: search
        ? {
            OR: [
              { name: { contains: search, mode: 'insensitive' } },
              { contactPerson: { contains: search, mode: 'insensitive' } },
              { phone: { contains: search, mode: 'insensitive' } },
            ],
          }
        : undefined,
      include: {
        _count: { select: { purchases: true, payments: true } },
      },
      orderBy: { name: 'asc' },
    });
    res.json({ success: true, data: suppliers });
  } catch (err) {
    next(err);
  }
});

router.get('/:id', authenticate, authorize('ADMIN', 'MANAGER'), async (req, res: Response, next: NextFunction) => {
  try {
    const supplier = await prisma.supplier.findUnique({
      where: { id: String(req.params.id) },
      include: {
        purchases: {
          orderBy: { purchaseDate: 'desc' },
          include: {
            recordedBy: { select: { name: true } },
            items: { include: { product: { select: { name: true, sku: true } } } },
          },
        },
        payments: {
          orderBy: { createdAt: 'desc' },
          include: { recordedBy: { select: { name: true } } },
        },
      },
    });
    if (!supplier) {
      throw new AppError('Supplier not found.', 404, 'NOT_FOUND');
    }
    res.json({ success: true, data: supplier });
  } catch (err) {
    next(err);
  }
});

router.post(
  '/',
  authenticate,
  authorize('ADMIN', 'MANAGER'),
  validateBody(supplierSchema),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const data = req.body as z.infer<typeof supplierSchema>;
      const supplier = await prisma.supplier.create({
        data: {
          name: data.name,
          contactPerson: data.contactPerson,
          phone: data.phone,
          email: data.email || null,
          address: data.address || null,
        },
      });
      res.status(201).json({ success: true, data: supplier });
    } catch (err) {
      next(err);
    }
  }
);

router.put(
  '/:id',
  authenticate,
  authorize('ADMIN', 'MANAGER'),
  validateBody(supplierSchema.partial()),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const data = req.body as Partial<z.infer<typeof supplierSchema>>;
      const supplier = await prisma.supplier.update({
        where: { id: String(req.params.id) },
        data: {
          ...data,
          ...(data.email === '' ? { email: null } : {}),
        },
      });
      res.json({ success: true, data: supplier });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/:id/purchases',
  authenticate,
  authorize('ADMIN', 'MANAGER'),
  validateBody(purchaseSchema),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const supplierId = String(req.params.id);
      const body = req.body as z.infer<typeof purchaseSchema>;
      const referenceNumber = body.referenceNumber || `PO-${Date.now().toString().slice(-8)}`;

      const result = await prisma.$transaction(async (tx) => {
        const supplier = await tx.supplier.findUnique({ where: { id: supplierId } });
        if (!supplier) {
          throw new AppError('Supplier not found.', 404, 'NOT_FOUND');
        }

        let totalAmount = 0;
        const lineItems = [];
        for (const item of body.items) {
          const prod = await tx.product.findUnique({ where: { id: item.productId } });
          if (!prod) {
            throw new AppError('Product in purchase order not found.', 404);
          }
          const lineTotal = roundMoney(item.quantity * item.unitCost);
          totalAmount = roundMoney(totalAmount + lineTotal);
          lineItems.push({
            productId: prod.id,
            quantity: item.quantity,
            unitCost: roundMoney(item.unitCost),
            lineTotal,
          });

          const nextStock = prod.currentStock + item.quantity;
          await tx.product.update({
            where: { id: prod.id },
            data: {
              currentStock: nextStock,
              purchasePrice: roundMoney(item.unitCost),
            },
          });

          await tx.inventoryMovement.create({
            data: {
              productId: prod.id,
              employeeId: req.user!.sub,
              type: 'STOCK_IN',
              quantityChange: item.quantity,
              previousStock: prod.currentStock,
              newStock: nextStock,
              referenceId: referenceNumber,
              reason: `Supplier Purchase from ${supplier.name}`,
            },
          });
        }

        const amountPaid = roundMoney(Math.min(body.amountPaid, totalAmount));
        const unpaid = roundMoney(totalAmount - amountPaid);

        const purchase = await tx.supplierPurchase.create({
          data: {
            referenceNumber,
            supplierId,
            recordedById: req.user!.sub,
            totalAmount,
            amountPaid,
            notes: body.notes ?? null,
            items: { create: lineItems },
          },
          include: {
            items: { include: { product: { select: { name: true, sku: true } } } },
          },
        });

        if (unpaid > 0) {
          await tx.supplier.update({
            where: { id: supplierId },
            data: {
              outstandingBalance: roundMoney(Number(supplier.outstandingBalance) + unpaid),
            },
          });
        }

        return purchase;
      });

      await createAuditLog({
        employeeId: req.user!.sub,
        action: 'SUPPLIER_PURCHASE',
        entity: 'SupplierPurchase',
        entityId: result.id,
        details: { supplierId, referenceNumber: result.referenceNumber, totalAmount: Number(result.totalAmount) },
      });

      res.status(201).json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/:id/payments',
  authenticate,
  authorize('ADMIN', 'MANAGER'),
  validateBody(supplierPaymentSchema),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const supplierId = String(req.params.id);
      const { amount, paymentMethod, reference } = req.body as z.infer<typeof supplierPaymentSchema>;

      const result = await prisma.$transaction(async (tx) => {
        const supplier = await tx.supplier.findUnique({ where: { id: supplierId } });
        if (!supplier) {
          throw new AppError('Supplier not found.', 404, 'NOT_FOUND');
        }
        const currentBal = Number(supplier.outstandingBalance);
        if (currentBal <= 0) {
          throw new AppError('Supplier has no outstanding balance.', 400, 'NO_BALANCE');
        }
        if (amount > currentBal) {
          throw new AppError(
            `Payment (R${amount.toFixed(2)}) exceeds supplier balance (R${currentBal.toFixed(2)}).`,
            400,
            'OVERPAYMENT'
          );
        }

        const updatedSupplier = await tx.supplier.update({
          where: { id: supplierId },
          data: { outstandingBalance: roundMoney(currentBal - amount) },
        });

        const payment = await tx.supplierPayment.create({
          data: {
            supplierId,
            amount: roundMoney(amount),
            paymentMethod,
            reference: reference || `SUP-PAY-${Date.now().toString().slice(-6)}`,
            recordedById: req.user!.sub,
          },
        });

        return { supplier: updatedSupplier, payment };
      });

      await createAuditLog({
        employeeId: req.user!.sub,
        action: 'SUPPLIER_PAYMENT',
        entity: 'Supplier',
        entityId: supplierId,
        details: { amount, paymentMethod },
      });

      res.status(201).json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  }
);

export default router;
