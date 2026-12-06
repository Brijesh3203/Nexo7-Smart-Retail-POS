import dotenv from 'dotenv';
import path from 'path';

dotenv.config({ path: path.resolve(process.cwd(), '.env') });

export const env = {
  PORT: parseInt(process.env.PORT || '4000', 10),
  NODE_ENV: process.env.NODE_ENV || 'development',
  CORS_ORIGIN: process.env.CORS_ORIGIN || 'http://localhost:5173',
  JWT_SECRET: process.env.JWT_SECRET || 'nexo7-demo-jwt-secret-change-in-production-2026',
  JWT_EXPIRES_IN: process.env.JWT_EXPIRES_IN || '12h',
  DATABASE_URL: process.env.DATABASE_URL || '',
  DEMO_ADMIN_RECOVERY_CODE: process.env.DEMO_ADMIN_RECOVERY_CODE || 'NEXO7-ADMIN-2026',
};
