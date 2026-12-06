import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/index';
import { prisma } from '../src/lib/prisma';

const app = createApp();

describe('Phase 5 & 6: Offline Sync, Conflict Resolution, Reports & Settings', () => {
  let adminToken = '';
  let cashierToken = '';
  let lowStockProductId = '';

  beforeAll(async () => {
    const adminLogin = await request(app)
      .post('/api/auth/login')
      .send({ employeeCode: 'EMP001', pin: '1234' });
    adminToken = adminLogin.body.data.token;

    const cashierLogin = await request(app)
      .post('/api/auth/login')
      .send({ employeeCode: 'EMP003', pin: '123456' });
    cashierToken = cashierLogin.body.data.token;

    // Pick Amasi (stock 3) to test offline conflict when selling 5 units offline
    const prodRes = await request(app)
      .get('/api/products?search=Amasi')
      .set('Authorization', `Bearer ${adminToken}`);
    lowStockProductId = prodRes.body.data[0].id;
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('POST /api/sync/transactions prevents duplicate idempotencyKey and flags stock conflicts for Admin review', async () => {
    const idemKey = `offline-idem-${Date.now()}`;
    const localTxId = `LOCAL-${Date.now()}`;

    const syncRes = await request(app)
      .post('/api/sync/transactions')
      .set('Authorization', `Bearer ${cashierToken}`)
      .send({
        transactions: [
          {
            localTransactionId: localTxId,
            idempotencyKey: idemKey,
            receiptNumber: `MC-OFF-${Date.now()}`,
            paymentMethod: 'CASH',
            amountReceived: 200,
            items: [{ productId: lowStockProductId, quantity: 5, discountAmount: 0 }],
          },
        ],
      });

    expect(syncRes.status).toBe(200);
    expect(syncRes.body.data.results[0].status).toBe('CONFLICT_FLAGGED');

    // Duplicate retry must be skipped
    const dupRes = await request(app)
      .post('/api/sync/transactions')
      .set('Authorization', `Bearer ${cashierToken}`)
      .send({
        transactions: [
          {
            localTransactionId: localTxId,
            idempotencyKey: idemKey,
            receiptNumber: `MC-OFF-${Date.now()}`,
            paymentMethod: 'CASH',
            amountReceived: 200,
            items: [{ productId: lowStockProductId, quantity: 5, discountAmount: 0 }],
          },
        ],
      });
    expect(dupRes.status).toBe(200);
    expect(dupRes.body.data.results[0].status).toBe('DUPLICATE_SKIPPED');

    // Admin views and resolves conflict
    const conflictsRes = await request(app)
      .get('/api/sync/conflicts')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(conflictsRes.status).toBe(200);
    const pending = conflictsRes.body.data.find(
      (c: { localTransactionId: string; status: string }) =>
        c.localTransactionId === localTxId && c.status === 'PENDING_REVIEW'
    );
    expect(pending).toBeTruthy();

    const resolveRes = await request(app)
      .post(`/api/sync/conflicts/${pending.id}/resolve`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'RESOLVED_RESTOCK', restockQuantity: 10, notes: 'Restocked shelf' });
    expect(resolveRes.status).toBe(200);
    expect(resolveRes.body.data.status).toBe('RESOLVED_RESTOCK');
  });

  it('GET /api/reports returns JSON reports and CSV exports for ADMIN/MANAGER', async () => {
    const jsonRes = await request(app)
      .get('/api/reports?type=product_performance')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(jsonRes.status).toBe(200);
    expect(jsonRes.body.data.columns.length).toBeGreaterThan(0);

    const csvRes = await request(app)
      .get('/api/reports?type=customer_credit&format=csv')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(csvRes.status).toBe(200);
    expect(csvRes.headers['content-type']).toContain('text/csv');
    expect(csvRes.text).toContain('Credit Limit');
  });

  it('GET /api/settings and POST /api/settings/demo-reset work for ADMIN', async () => {
    const setRes = await request(app)
      .get('/api/settings')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(setRes.status).toBe(200);
    expect(setRes.body.data.settings.currencyCode).toBe('ZAR');

    const resetRes = await request(app)
      .post('/api/settings/demo-reset')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(resetRes.status).toBe(200);
  });
});
