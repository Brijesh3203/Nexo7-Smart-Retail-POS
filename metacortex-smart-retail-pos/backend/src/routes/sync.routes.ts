import { Router, Response, NextFunction } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { authenticate, authorize, AuthenticatedRequest, AppError } from '../middleware/auth';
import { validateBody } from '../middleware/validate';
import { calculateTransactionTotals, roundMoney } from '../utils/calculations';
import { createAuditLog } from '../utils/security';

const router = Router();

const offlineTxSchema = z.object({
  localTransactionId: z.string().min(3).max(120),
  idempotencyKey: z.string().min(6).max(120),
  receiptNumber: z.string().min(3).max(80),
  customerId: z.string().uuid().optional().nullable(),
  cartDiscountType: z.enum(['NONE', 'FIXED', 'PERCENT']).default('NONE'),
  cartDiscountValue: z.coerce.number().min(0).default(0),
  paymentMethod: z.enum(['CASH', 'CARD_SIMULATED', 'UPI_SIMULATED', 'CUSTOMER_CREDIT']),
  amountReceived: z.coerce.number().min(0).default(0),
  notes: z.string().max(300).optional(),
  createdAt: z.string().optional(),
  items: z
    .array(
      z.object({
        productId: z.string().uuid(),
        quantity: z.coerce.number().int().positive(),
        discountAmount: z.coerce.number().min(0).default(0),
      })
    )
    .min(1),
});

const batchSyncSchema = z.object({
  transactions: z.array(offlineTxSchema).min(1).max(100),
});

const resolveConflictSchema = z.object({
  status: z.enum(['RESOLVED_ACCEPT', 'RESOLVED_RESTOCK', 'DISMISSED']),
  restockQuantity: z.coerce.number().int().min(0).optional(),
  notes: z.string().max(300).optional(),
});

router.post(
  '/transactions',
  authenticate,
  validateBody(batchSyncSchema),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const { transactions } = req.body as z.infer<typeof batchSyncSchema>;
      const settings = await prisma.storeSettings.findUnique({ where: { id: 1 } });
      const taxInclusive = Boolean(settings?.taxInclusive);

      const results: {
        localTransactionId: string;
        idempotencyKey: string;
        status: 'SYNCED' | 'DUPLICATE_SKIPPED' | 'CONFLICT_FLAGGED' | 'FAILED';
        serverTransactionId?: string;
        receiptNumber?: string;
        conflicts?: { productId: string; productName: string; resultingStock: number }[];
        error?: string;
      }[] = [];

      for (const offlineTx of transactions) {
        try {
          // 1. Idempotency check
          const existing = await prisma.transaction.findUnique({
            where: { idempotencyKey: offlineTx.idempotencyKey },
          });
          if (existing) {
            results.push({
              localTransactionId: offlineTx.localTransactionId,
              idempotencyKey: offlineTx.idempotencyKey,
              status: 'DUPLICATE_SKIPPED',
              serverTransactionId: existing.id,
              receiptNumber: existing.receiptNumber,
            });
            continue;
          }

          // 2. Consolidate & fetch authoritative products
          const qtyMap = new Map<string, { quantity: number; discountAmount: number }>();
          for (const item of offlineTx.items) {
            const prev = qtyMap.get(item.productId) || { quantity: 0, discountAmount: 0 };
            qtyMap.set(item.productId, {
              quantity: prev.quantity + item.quantity,
              discountAmount: roundMoney(prev.discountAmount + item.discountAmount),
            });
          }

          const productIds = Array.from(qtyMap.keys());
          const dbProducts = await prisma.product.findMany({
            where: { id: { in: productIds } },
          });
          if (dbProducts.length !== productIds.length) {
            throw new AppError('One or more products no longer exist on the server.', 400);
          }

          const prodMap = new Map(dbProducts.map((p) => [p.id, p]));
          const totals = calculateTransactionTotals({
            items: productIds.map((pid) => {
              const p = prodMap.get(pid)!;
              const reqItem = qtyMap.get(pid)!;
              return {
                productId: p.id,
                productName: p.name,
                sku: p.sku,
                quantity: reqItem.quantity,
                unitPrice: Number(p.sellingPrice),
                costPrice: Number(p.purchasePrice),
                taxPercent: Number(p.taxPercent),
                discountAmount: reqItem.discountAmount,
              };
            }),
            cartDiscountType: offlineTx.cartDiscountType,
            cartDiscountValue: offlineTx.cartDiscountValue,
            taxInclusive,
          });

          const amountReceived =
            offlineTx.paymentMethod === 'CASH'
              ? Math.max(roundMoney(offlineTx.amountReceived), totals.totalAmount)
              : offlineTx.paymentMethod === 'CUSTOMER_CREDIT'
                ? 0
                : totals.totalAmount;
          const changeGiven =
            offlineTx.paymentMethod === 'CASH'
              ? roundMoney(Math.max(0, amountReceived - totals.totalAmount))
              : 0;

          // Ensure unique receiptNumber if collision occurs
          const existingReceipt = await prisma.transaction.findUnique({
            where: { receiptNumber: offlineTx.receiptNumber },
          });
          const finalReceiptNumber = existingReceipt
            ? `${offlineTx.receiptNumber}-S${Date.now().toString().slice(-4)}`
            : offlineTx.receiptNumber;

          const detectedConflicts: {
            productId: string;
            productName: string;
            requestedQty: number;
            availableStockAtSync: number;
            resultingStock: number;
          }[] = [];

          const createdTx = await prisma.$transaction(async (tx) => {
            for (const item of totals.items) {
              const freshProd = await tx.product.findUnique({ where: { id: item.productId } });
              if (!freshProd) {
                throw new AppError(`Missing product ${item.productName}`, 404);
              }
              const available = freshProd.currentStock;
              const nextStock = available - item.quantity;
              const isConflict = available < item.quantity;

              if (isConflict) {
                detectedConflicts.push({
                  productId: freshProd.id,
                  productName: freshProd.name,
                  requestedQty: item.quantity,
                  availableStockAtSync: available,
                  resultingStock: nextStock,
                });
              }

              await tx.product.update({
                where: { id: freshProd.id },
                data: { currentStock: nextStock },
              });

              await tx.inventoryMovement.create({
                data: {
                  productId: freshProd.id,
                  employeeId: req.user!.sub,
                  type: isConflict ? 'SYNC_CONFLICT' : 'SALE',
                  quantityChange: -item.quantity,
                  previousStock: available,
                  newStock: nextStock,
                  referenceId: finalReceiptNumber,
                  reason: isConflict
                    ? `Offline Sync Conflict (${offlineTx.localTransactionId}): Sold ${item.quantity}, only ${available} on server`
                    : `Offline POS Sync (${offlineTx.localTransactionId})`,
                },
              });
            }

            if (offlineTx.customerId) {
              const customer = await tx.customer.findUnique({ where: { id: offlineTx.customerId } });
              if (customer) {
                const nextPurchases = roundMoney(Number(customer.totalPurchases) + totals.totalAmount);
                const nextBal =
                  offlineTx.paymentMethod === 'CUSTOMER_CREDIT'
                    ? roundMoney(Number(customer.outstandingBalance) + totals.totalAmount)
                    : Number(customer.outstandingBalance);

                await tx.customer.update({
                  where: { id: customer.id },
                  data: {
                    totalPurchases: nextPurchases,
                    outstandingBalance: nextBal,
                  },
                });
              }
            }

            const newTx = await tx.transaction.create({
              data: {
                receiptNumber: finalReceiptNumber,
                idempotencyKey: offlineTx.idempotencyKey,
                localTransactionId: offlineTx.localTransactionId,
                cashierId: req.user!.sub,
                customerId: offlineTx.customerId ?? null,
                subtotal: totals.subtotal,
                discountAmount: totals.discountAmount,
                cartDiscountType: offlineTx.cartDiscountType,
                cartDiscountValue: offlineTx.cartDiscountValue,
                taxAmount: totals.taxAmount,
                totalAmount: totals.totalAmount,
                estimatedCost: totals.estimatedCost,
                paymentMethod: offlineTx.paymentMethod,
                amountReceived,
                changeGiven,
                status: 'COMPLETED',
                isOfflineSynced: true,
                hasStockConflict: detectedConflicts.length > 0,
                notes: offlineTx.notes ?? 'Synced from offline POS queue',
                createdAt: offlineTx.createdAt ? new Date(offlineTx.createdAt) : new Date(),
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
            });

            for (const c of detectedConflicts) {
              await tx.syncConflict.create({
                data: {
                  transactionId: newTx.id,
                  localTransactionId: offlineTx.localTransactionId,
                  productId: c.productId,
                  requestedQty: c.requestedQty,
                  availableStockAtSync: c.availableStockAtSync,
                  resultingStock: c.resultingStock,
                  status: 'PENDING_REVIEW',
                },
              });
            }

            return newTx;
          });

          await createAuditLog({
            employeeId: req.user!.sub,
            action:
              detectedConflicts.length > 0 ? 'OFFLINE_SYNC_CONFLICT' : 'OFFLINE_SYNC_SUCCESS',
            entity: 'Transaction',
            entityId: createdTx.id,
            details: {
              localTransactionId: offlineTx.localTransactionId,
              receiptNumber: createdTx.receiptNumber,
              conflicts: detectedConflicts,
            },
          });

          results.push({
            localTransactionId: offlineTx.localTransactionId,
            idempotencyKey: offlineTx.idempotencyKey,
            status: detectedConflicts.length > 0 ? 'CONFLICT_FLAGGED' : 'SYNCED',
            serverTransactionId: createdTx.id,
            receiptNumber: createdTx.receiptNumber,
            conflicts: detectedConflicts.map((c) => ({
              productId: c.productId,
              productName: c.productName,
              resultingStock: c.resultingStock,
            })),
          });
        } catch (itemErr) {
          results.push({
            localTransactionId: offlineTx.localTransactionId,
            idempotencyKey: offlineTx.idempotencyKey,
            status: 'FAILED',
            error: itemErr instanceof Error ? itemErr.message : 'Sync validation failed',
          });
        }
      }

      res.json({ success: true, data: { results } });
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/conflicts',
  authenticate,
  authorize('ADMIN', 'MANAGER'),
  async (_req, res: Response, next: NextFunction) => {
    try {
      const conflicts = await prisma.syncConflict.findMany({
        include: {
          product: { select: { id: true, name: true, sku: true, currentStock: true } },
          transaction: { select: { id: true, receiptNumber: true, createdAt: true } },
        },
        orderBy: [{ status: 'asc' }, { createdAt: 'desc' }],
      });
      res.json({ success: true, data: conflicts });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/conflicts/:id/resolve',
  authenticate,
  authorize('ADMIN'),
  validateBody(resolveConflictSchema),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const conflictId = String(req.params.id);
      const { status, restockQuantity, notes } = req.body as z.infer<typeof resolveConflictSchema>;

      const resolved = await prisma.$transaction(async (tx) => {
        const conflict = await tx.syncConflict.findUnique({ where: { id: conflictId } });
        if (!conflict) {
          throw new AppError('Sync conflict record not found.', 404, 'NOT_FOUND');
        }
        if (conflict.status !== 'PENDING_REVIEW') {
          throw new AppError('This conflict has already been resolved.', 400);
        }

        if (status === 'RESOLVED_RESTOCK' && restockQuantity && restockQuantity > 0) {
          const prod = await tx.product.findUnique({ where: { id: conflict.productId } });
          if (prod) {
            const newStock = prod.currentStock + restockQuantity;
            await tx.product.update({
              where: { id: prod.id },
              data: { currentStock: newStock },
            });
            await tx.inventoryMovement.create({
              data: {
                productId: prod.id,
                employeeId: req.user!.sub,
                type: 'STOCK_IN',
                quantityChange: restockQuantity,
                previousStock: prod.currentStock,
                newStock,
                referenceId: conflict.localTransactionId,
                reason: `Conflict reconciliation restock (${notes || 'Admin review'})`,
              },
            });
          }
        }

        return tx.syncConflict.update({
          where: { id: conflictId },
          data: {
            status,
            resolutionNotes: notes ?? null,
            resolvedById: req.user!.sub,
            resolvedAt: new Date(),
          },
        });
      });

      await createAuditLog({
        employeeId: req.user!.sub,
        action: 'SYNC_CONFLICT_RESOLVED',
        entity: 'SyncConflict',
        entityId: conflictId,
        details: { status, restockQuantity, notes },
      });

      res.json({ success: true, data: resolved });
    } catch (err) {
      next(err);
    }
  }
);

export default router;
