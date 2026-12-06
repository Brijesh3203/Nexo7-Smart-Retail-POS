import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { Role } from '@prisma/client';
import { env } from '../config/env';
import { prisma } from '../lib/prisma';

const SALT_ROUNDS = 10;

export interface JwtPayload {
  sub: string;
  employeeCode: string;
  name: string;
  role: Role;
}

export async function hashSecret(value: string): Promise<string> {
  return bcrypt.hash(value, SALT_ROUNDS);
}

export async function verifySecret(value: string, hash: string): Promise<boolean> {
  return bcrypt.compare(value, hash);
}

export function signAuthToken(payload: JwtPayload): string {
  return jwt.sign(payload, env.JWT_SECRET, {
    expiresIn: env.JWT_EXPIRES_IN as jwt.SignOptions['expiresIn'],
  });
}

export function verifyAuthToken(token: string): JwtPayload {
  return jwt.verify(token, env.JWT_SECRET) as JwtPayload;
}

export function isValidPinFormat(pin: string): boolean {
  return /^(\d{4}|\d{6})$/.test(pin);
}

export function sanitizeString(input: string): string {
  return input.replace(/[<>]/g, '').trim();
}

export async function createAuditLog(params: {
  employeeId?: string | null;
  action: string;
  entity: string;
  entityId?: string | null;
  details?: Record<string, unknown> | string;
}): Promise<void> {
  try {
    await prisma.auditLog.create({
      data: {
        employeeId: params.employeeId ?? null,
        action: params.action,
        entity: params.entity,
        entityId: params.entityId ?? null,
        details:
          typeof params.details === 'string'
            ? params.details
            : params.details
              ? JSON.stringify(params.details)
              : null,
      },
    });
  } catch (err) {
    console.error('Audit log write failed:', err);
  }
}
