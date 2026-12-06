import { Router, Response, NextFunction } from 'express';
import { z } from 'zod';
import crypto from 'crypto';
import { PaymentMethod, TransactionStatus } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { authenticate, AuthenticatedRequest, AppError } from '../middleware/auth';
import { validateBody } from '../middleware/validate';
import { calculateTransactionTotals, roundMoney } from '../utils/calculations';
import { createAuditLog, verifySecret } from '../utils/security';

const router = Router();

const checkoutSchema = z.object({
  items: z
    .array(
      z.object({
        productId: z.string().uuid(),
        quantity: z.coerce.number().int().positive(),
        discountAmount: z.coerce.number().min(0).default(0),
      })
    )
    .min(1, 'Cart must contain at least one product.'),
  customerId: z.string().uuid().optional().nullable(),
  cartDiscountType: z.enum(['NONE', 'FIXED', 'PERCENT']).default('NONE'),
  cartDiscountValue: z.coerce.number().min(0).default(0),
  paymentMethod: z.enum(['CASH', 'CARD_SIMULATED', 'UPI_SIMULATED', 'CUSTOMER_CREDIT']),
  amountReceived: z.coerce.number().min(0).default(0),
  idempotencyKey: z.string().max(120).optional(),
  localTransactionId: z.string().max(120).optional(),
  notes: z.string().max(300).optional(),
});

const refundSchema = z.object({
  reason: z.string().min(3).max(240),
  action: z.enum(['REFUND', 'CANCEL']).default('REFUND'),
  authorizerPin: z.string().regex(/^(\d{4}|\d{6})$/).optional(),
});

function generateReceiptNumber(): string {
  const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const randPart = crypto.randomBytes(2).toString('hex').toUpperCase();
  const timePart = String(Date.now()).slice(-4);
  return `NX7-${datePart}-${timePart}${randPart}`;
}

router.get('/', authenticate, async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { search, startDate, endDate, paymentMethod, status } = req.query as {
      search?: string;
      startDate?: string;
      endDate?: string;
      paymentMethod?: PaymentMethod;
      status?: TransactionStatus;
    };

    const transactions = await prisma.transaction.findMany({
      where: {
        // CASHIER role only sees their own sales history
        ...(req.user!.role === 'CASHIER' ? { cashierId: req.user!.sub } : {}),
        ...(paymentMethod ? { paymentMethod } : {}),
        ...(status ? { status } : {}),
        ...(startDate || endDate
          ? {
              createdAt: {
                ...(startDate ? { gte: new Date(`${startDate}T00:00:00.000Z`) } : {}),
                ...(endDate ? { lte: new Date(`${endDate}T23:59:59.999Z`) } : {}),
              },
            }
          : {}),
        ...(search
          ? {
              OR: [
                { receiptNumber: { contains: search, mode: 'insensitive' } },
                { customer: { name: { contains: search, mode: 'insensitive' } } },
                { cashier: { name: { contains: search, mode: 'insensitive' } } },
              ],
            }
          : {}),
      },
      include: {
        cashier: { select: { id: true, name: true, employeeCode: true } },
        customer: { select: { id: true, name: true, phone: true } },
        items: true,
      },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });

    res.json({ success: true, data: transactions });
  } catch (err) {
    next(err);
  }
});

router.get('/:id', authenticate, async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const tx = await prisma.transaction.findUnique({
      where: { id: String(req.params.id) },
      include: {
        cashier: { select: { id: true, name: true, employeeCode: true } },
        customer: { select: { id: true, name: true, phone: true, address: true } },
        items: true,
      },
    });
    if (!tx) {
      throw new AppError('Transaction not found.', 404, 'NOT_FOUND');
    }
    if (req.user!.role === 'CASHIER' && tx.cashierId !== req.user!.sub) {
      throw new AppError('Cashiers can only view their own transactions.', 403, 'FORBIDDEN');
    }
    res.json({ success: true, data: tx });
  } catch (err) {
    next(err);
  }
});

router.post(
  '/',
  authenticate,
  validateBody(checkoutSchema),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const body = req.body as z.infer<typeof checkoutSchema>;
      const idempotencyKey = body.idempotencyKey || crypto.randomUUID();

      // Idempotency protection: return existing transaction if already processed
      const existing = await prisma.transaction.findUnique({
        where: { idempotencyKey },
        include: {
          cashier: { select: { id: true, name: true, employeeCode: true } },
          customer: { select: { id: true, name: true, phone: true } },
          items: true,
        },
      });
      if (existing) {
        res.status(200).json({ success: true, data: existing, duplicate: true });
        return;
      }

      const settings = await prisma.storeSettings.findUnique({ where: { id: 1 } });
      const taxInclusive = Boolean(settings?.taxInclusive);
      const allowNegativeStock = Boolean(settings?.allowNegativeStock);

      // Consolidate duplicate productIds in cart
      const qtyByProduct = new Map<string, { quantity: number; discountAmount: number }>();
      for (const item of body.items) {
        const prev = qtyByProduct.get(item.productId) || { quantity: 0, discountAmount: 0 };
        qtyByProduct.set(item.productId, {
          quantity: prev.quantity + item.quantity,
          discountAmount: roundMoney(prev.discountAmount + item.discountAmount),
        });
      }

      const productIds = Array.from(qtyByProduct.keys());
      const dbProducts = await prisma.product.findMany({
        where: { id: { in: productIds }, isActive: true },
      });

      if (dbProducts.length !== productIds.length) {
        throw new AppError('One or more products are unavailable or inactive.', 400, 'INVALID_PRODUCT');
      }

      const productMap = new Map(dbProducts.map((p) => [p.id, p]));
      const serverInputs = productIds.map((pid) => {
        const prod = productMap.get(pid)!;
        const requested = qtyByProduct.get(pid)!;
        return {
          productId: prod.id,
          productName: prod.name,
          sku: prod.sku,
          quantity: requested.quantity,
          unitPrice: Number(prod.sellingPrice),
          costPrice: Number(prod.purchasePrice),
          taxPercent: Number(prod.taxPercent),
          discountAmount: requested.discountAmount,
        };
      });

      const totals = calculateTransactionTotals({
        items: serverInputs,
        cartDiscountType: body.cartDiscountType,
        cartDiscountValue: body.cartDiscountValue,
        taxInclusive,
      });

      let amountReceived = roundMoney(body.amountReceived);
      let changeGiven = 0;

      if (body.paymentMethod === 'CASH') {
        if (amountReceived < totals.totalAmount) {
          throw new AppError(
            `Cash received (${amountReceived.toFixed(2)}) is less than grand total (${totals.totalAmount.toFixed(2)}).`,
            400,
            'INSUFFICIENT_PAYMENT'
          );
        }
        changeGiven = roundMoney(amountReceived - totals.totalAmount);
      } else if (body.paymentMethod === 'CUSTOMER_CREDIT') {
        if (!body.customerId) {
          throw new AppError('Please select a customer for Customer Credit sales.', 400, 'CUSTOMER_REQUIRED');
        }
        amountReceived = 0;
        changeGiven = 0;
      } else {
        // CARD_SIMULATED or UPI_SIMULATED
        amountReceived = totals.totalAmount;
        changeGiven = 0;
      }

      const receiptNumber = generateReceiptNumber();

      const created = await prisma.$transaction(async (tx) => {
        // Re-check stock atomically inside transaction
        for (const item of totals.items) {
          const freshProd = await tx.product.findUnique({ where: { id: item.productId } });
          if (!freshProd) {
            throw new AppError(`Product ${item.productName} not found.`, 404);
          }
          if (freshProd.currentStock < item.quantity && !allowNegativeStock) {
            throw new AppError(
              `Insufficient stock for ${freshProd.name}. Available: ${freshProd.currentStock}, requested: ${item.quantity}.`,
              400,
              'INSUFFICIENT_STOCK'
            );
          }

          const newStock = freshProd.currentStock - item.quantity;
          await tx.product.update({
            where: { id: freshProd.id },
            data: { currentStock: newStock },
          });

          await tx.inventoryMovement.create({
            data: {
              productId: freshProd.id,
              employeeId: req.user!.sub,
              type: 'SALE',
              quantityChange: -item.quantity,
              previousStock: freshProd.currentStock,
              newStock,
              referenceId: receiptNumber,
              reason: `POS Sale ${receiptNumber}`,
            },
          });
        }

        // Validate & update Customer credit / totalPurchases
        if (body.customerId) {
          const customer = await tx.customer.findUnique({ where: { id: body.customerId } });
          if (!customer) {
            throw new AppError('Selected customer not found.', 404, 'CUSTOMER_NOT_FOUND');
          }

          if (body.paymentMethod === 'CUSTOMER_CREDIT') {
            const newBalance = roundMoney(Number(customer.outstandingBalance) + totals.totalAmount);
            if (newBalance > Number(customer.creditLimit)) {
              throw new AppError(
                `Credit limit exceeded for ${customer.name}. Limit: R${Number(customer.creditLimit).toFixed(2)}, Projected Balance: R${newBalance.toFixed(2)}.`,
                400,
                'CREDIT_LIMIT_EXCEEDED'
              );
            }
            await tx.customer.update({
              where: { id: customer.id },
              data: {
                outstandingBalance: newBalance,
                totalPurchases: roundMoney(Number(customer.totalPurchases) + totals.totalAmount),
              },
            });
          } else {
            await tx.customer.update({
              where: { id: customer.id },
              data: {
                totalPurchases: roundMoney(Number(customer.totalPurchases) + totals.totalAmount),
              },
            });
          }
        }

        return tx.transaction.create({
          data: {
            receiptNumber,
            idempotencyKey,
            localTransactionId: body.localTransactionId ?? null,
            cashierId: req.user!.sub,
            customerId: body.customerId ?? null,
            subtotal: totals.subtotal,
            discountAmount: totals.discountAmount,
            cartDiscountType: body.cartDiscountType,
            cartDiscountValue: body.cartDiscountValue,
            taxAmount: totals.taxAmount,
            totalAmount: totals.totalAmount,
            estimatedCost: totals.estimatedCost,
            paymentMethod: body.paymentMethod,
            amountReceived,
            changeGiven,
            status: 'COMPLETED',
            notes: body.notes ?? null,
            items: {
              create: totals.items.map((i) => ({
                productId: i.productId,
                productName: i.productName,
                sku: i.sku,
                quantity: i.quantity,
                unitPrice: i.unitPrice,
                costPrice: i.costPrice,
                discountAmount: i.discountAmount,
                taxPercent: i.taxPercent,
                taxAmount: i.taxAmount,
                lineTotal: i.lineTotal,
              })),
            },
          },
          include: {
            cashier: { select: { id: true, name: true, employeeCode: true } },
            customer: { select: { id: true, name: true, phone: true } },
            items: true,
          },
        });
      });

      await createAuditLog({
        employeeId: req.user!.sub,
        action: 'TRANSACTION_CREATE',
        entity: 'Transaction',
        entityId: created.id,
        details: {
          receiptNumber: created.receiptNumber,
          totalAmount: Number(created.totalAmount),
          paymentMethod: created.paymentMethod,
        },
      });

      res.status(201).json({ success: true, data: created });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/:id/refund',
  authenticate,
  validateBody(refundSchema),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const { reason, action, authorizerPin } = req.body as z.infer<typeof refundSchema>;
      const txId = String(req.params.id);

      let authorizedById = req.user!.sub;
      if (req.user!.role === 'CASHIER') {
        if (!authorizerPin) {
          throw new AppError(
            'Admin or Manager authorization PIN is required for refunds/cancellations.',
            403,
            'AUTHORIZATION_REQUIRED'
          );
        }
        const supervisors = await prisma.employee.findMany({
          where: { isActive: true, role: { in: ['ADMIN', 'MANAGER'] } },
        });
        let matched = null;
        for (const sup of supervisors) {
          if (await verifySecret(authorizerPin, sup.pinHash)) {
            matched = sup;
            break;
          }
        }
        if (!matched) {
          throw new AppError('Invalid Admin/Manager authorization PIN.', 403, 'INVALID_AUTH_PIN');
        }
        authorizedById = matched.id;
      }

      const updated = await prisma.$transaction(async (tx) => {
        const existing = await tx.transaction.findUnique({
          where: { id: txId },
          include: { items: true },
        });
        if (!existing) {
          throw new AppError('Transaction not found.', 404, 'NOT_FOUND');
        }
        if (existing.status !== 'COMPLETED') {
          throw new AppError(
            `Transaction is already ${existing.status}.`,
            400,
            'ALREADY_PROCESSED'
          );
        }

        // Restore stock for each item
        for (const item of existing.items) {
          const prod = await tx.product.findUnique({ where: { id: item.productId } });
          if (prod) {
            const newStock = prod.currentStock + item.quantity;
            await tx.product.update({
              where: { id: prod.id },
              data: { currentStock: newStock },
            });
            await tx.inventoryMovement.create({
              data: {
                productId: prod.id,
                employeeId: authorizedById,
                type: 'REFUND',
                quantityChange: item.quantity,
                previousStock: prod.currentStock,
                newStock,
                referenceId: existing.receiptNumber,
                reason: `${action}: ${reason}`,
              },
            });
          }
        }

        // Adjust customer purchase total and credit balance if applicable
        if (existing.customerId) {
          const customer = await tx.customer.findUnique({ where: { id: existing.customerId } });
          if (customer) {
            const nextPurchases = roundMoney(
              Math.max(0, Number(customer.totalPurchases) - Number(existing.totalAmount))
            );
            const nextBalance =
              existing.paymentMethod === 'CUSTOMER_CREDIT'
                ? roundMoney(
                    Math.max(0, Number(customer.outstandingBalance) - Number(existing.totalAmount))
                  )
                : Number(customer.outstandingBalance);

            await tx.customer.update({
              where: { id: customer.id },
              data: {
                totalPurchases: nextPurchases,
                outstandingBalance: nextBalance,
              },
            });
          }
        }

        return tx.transaction.update({
          where: { id: txId },
          data: {
            status: action === 'CANCEL' ? 'CANCELLED' : 'REFUNDED',
            refundedById: authorizedById,
            refundReason: reason,
            refundedAt: new Date(),
          },
          include: {
            cashier: { select: { id: true, name: true, employeeCode: true } },
            customer: { select: { id: true, name: true, phone: true } },
            items: true,
          },
        });
      });

      await createAuditLog({
        employeeId: authorizedById,
        action: `TRANSACTION_${action}`,
        entity: 'Transaction',
        entityId: updated.id,
        details: { receiptNumber: updated.receiptNumber, reason },
      });

      res.json({ success: true, data: updated });
    } catch (err) {
      next(err);
    }
  }
);

export default router;
