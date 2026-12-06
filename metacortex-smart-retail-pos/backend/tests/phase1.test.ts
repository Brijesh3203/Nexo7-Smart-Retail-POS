import { describe, it, expect, afterAll } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/index';
import { prisma } from '../src/lib/prisma';

const app = createApp();

describe('Phase 1: Health & Authentication', () => {
  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('GET /api/health returns service status', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.demoMode).toBe(true);
  });

  it('GET /api/auth/demo-accounts returns employees without pinHash', async () => {
    const res = await request(app).get('/api/auth/demo-accounts');
    expect(res.status).toBe(200);
    expect(res.body.data.employees.length).toBe(3);
    for (const emp of res.body.data.employees) {
      expect(emp.pinHash).toBeUndefined();
    }
  });

  it('POST /api/auth/login succeeds for Admin (4-digit), Manager (4-digit), Cashier (6-digit)', async () => {
    const adminRes = await request(app)
      .post('/api/auth/login')
      .send({ employeeCode: 'EMP001', pin: '1234' });
    expect(adminRes.status).toBe(200);
    expect(adminRes.body.data.user.role).toBe('ADMIN');
    expect(adminRes.body.data.token).toBeTruthy();

    const mgrRes = await request(app)
      .post('/api/auth/login')
      .send({ employeeCode: 'EMP002', pin: '5678' });
    expect(mgrRes.status).toBe(200);
    expect(mgrRes.body.data.user.role).toBe('MANAGER');

    const cashRes = await request(app)
      .post('/api/auth/login')
      .send({ employeeCode: 'EMP003', pin: '123456' });
    expect(cashRes.status).toBe(200);
    expect(cashRes.body.data.user.role).toBe('CASHIER');
  });

  it('POST /api/auth/login rejects wrong PIN', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .send({ employeeCode: 'EMP001', pin: '9999' });
    expect(res.status).toBe(401);
    expect(res.body.success).toBe(false);
  });

  it('GET /api/auth/me requires valid JWT', async () => {
    const unauth = await request(app).get('/api/auth/me');
    expect(unauth.status).toBe(401);

    const login = await request(app)
      .post('/api/auth/login')
      .send({ employeeCode: 'EMP001', pin: '1234' });
    const token = login.body.data.token;

    const meRes = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${token}`);
    expect(meRes.status).toBe(200);
    expect(meRes.body.data.employeeCode).toBe('EMP001');
  });

  it('POST /api/auth/forgot-pin resets Admin PIN with valid recovery code and rejects Cashier', async () => {
    const cashierAttempt = await request(app)
      .post('/api/auth/forgot-pin')
      .send({ employeeCode: 'EMP003', recoveryCode: 'NEXO7-ADMIN-2026', newPin: '4321' });
    expect(cashierAttempt.status).toBe(403);

    const resetRes = await request(app)
      .post('/api/auth/forgot-pin')
      .send({ employeeCode: 'EMP001', recoveryCode: 'NEXO7-ADMIN-2026', newPin: '4321' });
    expect(resetRes.status).toBe(200);

    const loginNew = await request(app)
      .post('/api/auth/login')
      .send({ employeeCode: 'EMP001', pin: '4321' });
    expect(loginNew.status).toBe(200);

    // Restore original demo PIN 1234
    const restoreRes = await request(app)
      .post('/api/auth/forgot-pin')
      .send({ employeeCode: 'EMP001', recoveryCode: 'NEXO7-ADMIN-2026', newPin: '1234' });
    expect(restoreRes.status).toBe(200);
  });
});
