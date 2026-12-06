import { Request, Response, NextFunction } from 'express';
import { Role } from '@prisma/client';
import { verifyAuthToken, JwtPayload } from '../utils/security';
import { prisma } from '../lib/prisma';

export interface AuthenticatedRequest extends Request {
  user?: JwtPayload;
}

export class AppError extends Error {
  statusCode: number;
  code: string;
  details?: unknown;

  constructor(message: string, statusCode = 400, code = 'BAD_REQUEST', details?: unknown) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
    Object.setPrototypeOf(this, AppError.prototype);
  }
}

export async function authenticate(
  req: AuthenticatedRequest,
  _res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw new AppError('Authentication required. Please log in.', 401, 'UNAUTHORIZED');
    }

    const token = authHeader.slice(7).trim();
    const decoded = verifyAuthToken(token);

    // Ensure employee still exists and is active
    const employee = await prisma.employee.findUnique({
      where: { id: decoded.sub },
      select: { id: true, isActive: true, role: true, employeeCode: true, name: true },
    });

    if (!employee || !employee.isActive) {
      throw new AppError('Account is inactive or no longer exists.', 401, 'ACCOUNT_INACTIVE');
    }

    req.user = {
      sub: employee.id,
      employeeCode: employee.employeeCode,
      name: employee.name,
      role: employee.role,
    };

    next();
  } catch (err) {
    if (err instanceof AppError) {
      next(err);
      return;
    }
    next(new AppError('Invalid or expired authentication token.', 401, 'INVALID_TOKEN'));
  }
}

export function authorize(...allowedRoles: Role[]) {
  return (req: AuthenticatedRequest, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      next(new AppError('Authentication required.', 401, 'UNAUTHORIZED'));
      return;
    }

    if (!allowedRoles.includes(req.user.role)) {
      next(
        new AppError(
          `Access denied. Required role: ${allowedRoles.join(' or ')}.`,
          403,
          'FORBIDDEN'
        )
      );
      return;
    }

    next();
  };
}
