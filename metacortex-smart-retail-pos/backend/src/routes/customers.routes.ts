import { Router, Response, NextFunction } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { authenticate, authorize, AuthenticatedRequest, AppError } from '../middleware/auth';
import { validateBody } from '../middleware/validate';
import { roundMoney } from '../utils/calculations';
import { createAuditLog } from '../utils/security';

const router = Router();

const customerSchema = z.object({
  name: z.string().min(2).max(120),
  phone: z.string().min(6).max(30),
  email: z.string().email().optional().nullable().or(z.literal('')),
  address: z.string().max(240).optional().nullable(),
  customerType: z.enum(['WALK_IN', 'REGULAR', 'CREDIT', 'WHOLESALE']).default('REGULAR'),
  creditLimit: z.coerce.number().min(0).default(0),
});

const customerPaymentSchema = z.object({
  amount: z.coerce.number().positive(),
  paymentMethod: z.enum(['CASH', 'CARD_SIMULATED', 'UPI_SIMULATED']).default('CASH'),
  reference: z.string().max(100).optional(),
});

router.get('/', authenticate, async (req, res: Response, next: NextFunction) => {
  try {
    const { search, type } = req.query as { search?: string; type?: string };
    const customers = await prisma.customer.findMany({
      where: {
        ...(type ? { customerType: type as never } : {}),
        ...(search
          ? {
              OR: [
                { name: { contains: search, mode: 'insensitive' } },
                { phone: { contains: search, mode: 'insensitive' } },
                { email: { contains: search, mode: 'insensitive' } },
              ],
            }
          : {}),
      },
      orderBy: { name: 'asc' },
    });
    res.json({ success: true, data: customers });
  } catch (err) {
    next(err);
  }
});

router.get('/:id', authenticate, async (req, res: Response, next: NextFunction) => {
  try {
    const customer = await prisma.customer.findUnique({
      where: { id: String(req.params.id) },
      include: {
        transactions: {
          orderBy: { createdAt: 'desc' },
          take: 50,
          include: {
            items: true,
            cashier: { select: { name: true } },
          },
        },
        payments: {
          orderBy: { createdAt: 'desc' },
          take: 50,
          include: { recordedBy: { select: { name: true } } },
        },
      },
    });
    if (!customer) {
      throw new AppError('Customer not found.', 404, 'NOT_FOUND');
    }
    res.json({ success: true, data: customer });
  } catch (err) {
    next(err);
  }
});

router.post(
  '/',
  authenticate,
  validateBody(customerSchema),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const data = req.body as z.infer<typeof customerSchema>;
      // Only ADMIN/MANAGER can set non-zero credit limits directly
      const creditLimit =
        req.user!.role === 'CASHIER' ? 0 : roundMoney(data.creditLimit);

      const created = await prisma.customer.create({
        data: {
          name: data.name,
          phone: data.phone,
          email: data.email || null,
          address: data.address || null,
          customerType: data.customerType,
          creditLimit,
        },
      });

      await createAuditLog({
        employeeId: req.user!.sub,
        action: 'CUSTOMER_CREATED',
        entity: 'Customer',
        entityId: created.id,
        details: { name: created.name, phone: created.phone },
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
  validateBody(customerSchema.partial()),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const data = req.body as Partial<z.infer<typeof customerSchema>>;
      const updated = await prisma.customer.update({
        where: { id: String(req.params.id) },
        data: {
          ...data,
          ...(data.email === '' ? { email: null } : {}),
        },
      });
      res.json({ success: true, data: updated });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/:id/payments',
  authenticate,
  validateBody(customerPaymentSchema),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const customerId = String(req.params.id);
      const { amount, paymentMethod, reference } = req.body as z.infer<typeof customerPaymentSchema>;

      const result = await prisma.$transaction(async (tx) => {
        const customer = await tx.customer.findUnique({ where: { id: customerId } });
        if (!customer) {
          throw new AppError('Customer not found.', 404, 'NOT_FOUND');
        }
        const currentBalance = Number(customer.outstandingBalance);
        if (currentBalance <= 0) {
          throw new AppError('Customer has no outstanding balance.', 400, 'NO_BALANCE');
        }
        if (amount > currentBalance) {
          throw new AppError(
            `Payment amount (R${amount.toFixed(2)}) exceeds outstanding balance (R${currentBalance.toFixed(2)}).`,
            400,
            'OVERPAYMENT'
          );
        }

        const nextBalance = roundMoney(currentBalance - amount);
        const updatedCustomer = await tx.customer.update({
          where: { id: customerId },
          data: { outstandingBalance: nextBalance },
        });

        const payment = await tx.customerPayment.create({
          data: {
            customerId,
            amount: roundMoney(amount),
            paymentMethod,
            reference: reference || `CUST-PAY-${Date.now().toString().slice(-6)}`,
            recordedById: req.user!.sub,
          },
        });

        return { customer: updatedCustomer, payment };
      });

      await createAuditLog({
        employeeId: req.user!.sub,
        action: 'CUSTOMER_PAYMENT',
        entity: 'Customer',
        entityId: customerId,
        details: { amount, paymentMethod },
      });

      res.status(201).json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  }
);

export default router;
