import { Router, Response, NextFunction } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { authenticate, authorize, AuthenticatedRequest, AppError } from '../middleware/auth';
import { validateBody } from '../middleware/validate';
import { hashSecret, isValidPinFormat, createAuditLog } from '../utils/security';
import { seedDatabase } from '../services/seedService';

const router = Router();

const settingsSchema = z.object({
  storeName: z.string().min(2).max(120).optional(),
  brandName: z.string().min(2).max(120).optional(),
  address: z.string().min(2).max(240).optional(),
  phone: z.string().min(4).max(40).optional(),
  email: z.string().email().optional(),
  currencyCode: z.string().min(3).max(5).optional(),
  currencySymbol: z.string().min(1).max(5).optional(),
  defaultTaxRate: z.coerce.number().min(0).max(50).optional(),
  taxInclusive: z.boolean().optional(),
  receiptHeader: z.string().max(240).optional(),
  receiptFooter: z.string().max(240).optional(),
  allowNegativeStock: z.boolean().optional(),
  language: z.enum(['en', 'zu', 'st']).optional(),
});

const createEmployeeSchema = z.object({
  employeeCode: z.string().min(3).max(20),
  name: z.string().min(2).max(100),
  email: z.string().email().optional().nullable().or(z.literal('')),
  phone: z.string().max(30).optional().nullable(),
  role: z.enum(['ADMIN', 'MANAGER', 'CASHIER']),
  pin: z.string().regex(/^(\d{4}|\d{6})$/, 'PIN must be 4 or 6 digits'),
});

const updateEmployeeSchema = z.object({
  name: z.string().min(2).max(100).optional(),
  email: z.string().email().optional().nullable().or(z.literal('')),
  phone: z.string().max(30).optional().nullable(),
  role: z.enum(['ADMIN', 'MANAGER', 'CASHIER']).optional(),
  isActive: z.boolean().optional(),
  newPin: z.string().regex(/^(\d{4}|\d{6})$/).optional(),
});

router.get('/public', authenticate, async (_req, res: Response, next: NextFunction) => {
  try {
    const settings = await prisma.storeSettings.findUnique({ where: { id: 1 } });
    res.json({ success: true, data: settings });
  } catch (err) {
    next(err);
  }
});

router.get('/', authenticate, authorize('ADMIN'), async (_req, res: Response, next: NextFunction) => {
  try {
    const [settings, employees, auditLogs] = await Promise.all([
      prisma.storeSettings.findUnique({ where: { id: 1 } }),
      prisma.employee.findMany({
        select: {
          id: true,
          employeeCode: true,
          name: true,
          email: true,
          phone: true,
          role: true,
          isActive: true,
          createdAt: true,
        },
        orderBy: { employeeCode: 'asc' },
      }),
      prisma.auditLog.findMany({
        take: 40,
        orderBy: { createdAt: 'desc' },
        include: { employee: { select: { name: true, employeeCode: true } } },
      }),
    ]);

    res.json({ success: true, data: { settings, employees, auditLogs } });
  } catch (err) {
    next(err);
  }
});

router.put(
  '/',
  authenticate,
  authorize('ADMIN'),
  validateBody(settingsSchema),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const updated = await prisma.storeSettings.update({
        where: { id: 1 },
        data: req.body,
      });

      await createAuditLog({
        employeeId: req.user!.sub,
        action: 'SETTINGS_UPDATED',
        entity: 'StoreSettings',
        entityId: '1',
        details: req.body,
      });

      res.json({ success: true, data: updated });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/employees',
  authenticate,
  authorize('ADMIN'),
  validateBody(createEmployeeSchema),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const data = req.body as z.infer<typeof createEmployeeSchema>;
      if (!isValidPinFormat(data.pin)) {
        throw new AppError('PIN must be 4 or 6 digits.', 400);
      }
      const pinHash = await hashSecret(data.pin);
      const employee = await prisma.employee.create({
        data: {
          employeeCode: data.employeeCode.toUpperCase(),
          name: data.name,
          email: data.email || null,
          phone: data.phone || null,
          role: data.role,
          pinHash,
        },
        select: {
          id: true,
          employeeCode: true,
          name: true,
          email: true,
          phone: true,
          role: true,
          isActive: true,
        },
      });

      await createAuditLog({
        employeeId: req.user!.sub,
        action: 'EMPLOYEE_CREATED',
        entity: 'Employee',
        entityId: employee.id,
        details: { employeeCode: employee.employeeCode, role: employee.role },
      });

      res.status(201).json({ success: true, data: employee });
    } catch (err) {
      next(err);
    }
  }
);

router.put(
  '/employees/:id',
  authenticate,
  authorize('ADMIN'),
  validateBody(updateEmployeeSchema),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const empId = String(req.params.id);
      const data = req.body as z.infer<typeof updateEmployeeSchema>;
      const pinHash = data.newPin ? await hashSecret(data.newPin) : undefined;

      const updated = await prisma.employee.update({
        where: { id: empId },
        data: {
          ...(data.name !== undefined ? { name: data.name } : {}),
          ...(data.email !== undefined ? { email: data.email || null } : {}),
          ...(data.phone !== undefined ? { phone: data.phone || null } : {}),
          ...(data.role !== undefined ? { role: data.role } : {}),
          ...(data.isActive !== undefined ? { isActive: data.isActive } : {}),
          ...(pinHash ? { pinHash } : {}),
        },
        select: {
          id: true,
          employeeCode: true,
          name: true,
          email: true,
          phone: true,
          role: true,
          isActive: true,
        },
      });

      await createAuditLog({
        employeeId: req.user!.sub,
        action: data.newPin ? 'EMPLOYEE_PIN_CHANGED' : 'EMPLOYEE_UPDATED',
        entity: 'Employee',
        entityId: empId,
        details: { role: updated.role, isActive: updated.isActive },
      });

      res.json({ success: true, data: updated });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/demo-reset',
  authenticate,
  authorize('ADMIN'),
  async (_req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      await seedDatabase(prisma);
      res.json({
        success: true,
        message: 'Demo data has been reset to initial SMART RETAIL DEMO STORE state.',
      });
    } catch (err) {
      next(err);
    }
  }
);

export default router;
