import { Router, Response, NextFunction } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { validateBody } from '../middleware/validate';
import { authenticate, AuthenticatedRequest, AppError } from '../middleware/auth';
import {
  verifySecret,
  hashSecret,
  signAuthToken,
  isValidPinFormat,
  createAuditLog,
} from '../utils/security';

const router = Router();

const pinLoginSchema = z.object({
  employeeCode: z.string().min(1).max(32).optional(),
  role: z.enum(['ADMIN', 'MANAGER', 'CASHIER']).optional(),
  pin: z.string().regex(/^(\d{4}|\d{6})$/, 'PIN must be 4 or 6 digits'),
});

const forgotPinSchema = z.object({
  employeeCode: z.string().min(1),
  recoveryCode: z.string().min(4),
  newPin: z.string().regex(/^(\d{4}|\d{6})$/, 'New PIN must be 4 or 6 digits'),
});

/**
 * GET /api/auth/demo-accounts
 * Public endpoint returning non-sensitive employee list & demo login guide for the Demo Login screen.
 * Never exposes PIN hashes or real production secrets.
 */
router.get('/demo-accounts', async (_req, res: Response, next: NextFunction) => {
  try {
    const employees = await prisma.employee.findMany({
      where: { isActive: true },
      select: {
        id: true,
        employeeCode: true,
        name: true,
        role: true,
      },
      orderBy: [{ role: 'asc' }, { employeeCode: 'asc' }],
    });

    const settings = await prisma.storeSettings.findUnique({ where: { id: 1 } });

    res.json({
      success: true,
      data: {
        demoMode: true,
        storeName: settings?.storeName ?? 'NEXO7 SMART RETAIL STORE',
        brandName: settings?.brandName ?? 'Nexo7 Smart Retail POS',
        employees,
        demoCredentialsGuide: [
          { employeeCode: 'EMP001', role: 'ADMIN', pin: '1234', label: 'Admin (4-digit PIN)' },
          { employeeCode: 'EMP002', role: 'MANAGER', pin: '5678', label: 'Manager (4-digit PIN)' },
          { employeeCode: 'EMP003', role: 'CASHIER', pin: '123456', label: 'Cashier (6-digit PIN)' },
        ],
      },
    });
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/auth/login
 * Authenticates by employeeCode + PIN, or by PIN + optional role across active employees.
 */
router.post(
  '/login',
  validateBody(pinLoginSchema),
  async (req, res: Response, next: NextFunction) => {
    try {
      const { employeeCode, role, pin } = req.body as z.infer<typeof pinLoginSchema>;

      if (!isValidPinFormat(pin)) {
        throw new AppError('PIN must be 4 or 6 numeric digits.', 400, 'INVALID_PIN_FORMAT');
      }

      const candidates = await prisma.employee.findMany({
        where: {
          isActive: true,
          ...(employeeCode ? { employeeCode: employeeCode.toUpperCase() } : {}),
          ...(role ? { role } : {}),
        },
      });

      let matchedEmployee = null;
      for (const candidate of candidates) {
        const isMatch = await verifySecret(pin, candidate.pinHash);
        if (isMatch) {
          matchedEmployee = candidate;
          break;
        }
      }

      if (!matchedEmployee) {
        await createAuditLog({
          action: 'LOGIN_FAILED',
          entity: 'Employee',
          details: { employeeCode: employeeCode || null, role: role || null },
        });
        throw new AppError('Invalid employee selection or PIN.', 401, 'INVALID_CREDENTIALS');
      }

      const token = signAuthToken({
        sub: matchedEmployee.id,
        employeeCode: matchedEmployee.employeeCode,
        name: matchedEmployee.name,
        role: matchedEmployee.role,
      });

      await createAuditLog({
        employeeId: matchedEmployee.id,
        action: 'LOGIN_SUCCESS',
        entity: 'Employee',
        entityId: matchedEmployee.id,
        details: { role: matchedEmployee.role },
      });

      res.json({
        success: true,
        data: {
          token,
          user: {
            id: matchedEmployee.id,
            employeeCode: matchedEmployee.employeeCode,
            name: matchedEmployee.name,
            email: matchedEmployee.email,
            role: matchedEmployee.role,
          },
        },
      });
    } catch (err) {
      next(err);
    }
  }
);

/**
 * POST /api/auth/forgot-pin
 * Authorized Admin PIN recovery using the hashed recovery code.
 */
router.post(
  '/forgot-pin',
  validateBody(forgotPinSchema),
  async (req, res: Response, next: NextFunction) => {
    try {
      const { employeeCode, recoveryCode, newPin } = req.body as z.infer<typeof forgotPinSchema>;

      const admin = await prisma.employee.findUnique({
        where: { employeeCode: employeeCode.toUpperCase() },
      });

      if (!admin || !admin.isActive || admin.role !== 'ADMIN') {
        throw new AppError(
          'PIN recovery is only available for active Administrator accounts.',
          403,
          'ADMIN_RECOVERY_ONLY'
        );
      }

      if (!admin.recoveryCodeHash) {
        throw new AppError('Recovery code not configured for this admin.', 400, 'NO_RECOVERY_CODE');
      }

      const validRecovery = await verifySecret(recoveryCode, admin.recoveryCodeHash);
      if (!validRecovery) {
        await createAuditLog({
          employeeId: admin.id,
          action: 'PIN_RESET_FAILED',
          entity: 'Employee',
          entityId: admin.id,
          details: 'Invalid recovery code entered',
        });
        throw new AppError('Invalid administrator recovery code.', 401, 'INVALID_RECOVERY_CODE');
      }

      const newPinHash = await hashSecret(newPin);
      await prisma.employee.update({
        where: { id: admin.id },
        data: { pinHash: newPinHash },
      });

      await createAuditLog({
        employeeId: admin.id,
        action: 'PIN_RESET',
        entity: 'Employee',
        entityId: admin.id,
        details: 'Admin PIN reset via recovery code',
      });

      res.json({
        success: true,
        message: 'Administrator PIN has been reset successfully. You may now log in with your new PIN.',
      });
    } catch (err) {
      next(err);
    }
  }
);

/**
 * GET /api/auth/me
 */
router.get('/me', authenticate, async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const employee = await prisma.employee.findUnique({
      where: { id: req.user!.sub },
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
    res.json({ success: true, data: employee });
  } catch (err) {
    next(err);
  }
});

export default router;
