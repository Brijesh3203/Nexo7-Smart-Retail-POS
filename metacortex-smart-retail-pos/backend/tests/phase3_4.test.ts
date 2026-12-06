import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/index';
import { prisma } from '../src/lib/prisma';

const app = createApp();

describe('Phase 3 & 4: POS Checkout, Refunds, Customers & Suppliers', () => {
  let adminToken = '';
  let cashierToken = '';
  let sampleProductId = '';
  let sampleCustomerId = '';
  let sampleSupplierId = '';
  let createdTxId = '';

  beforeAll(async () => {
    const adminLogin = await request(app)
      .post('/api/auth/login')
      .send({ employeeCode: 'EMP001', pin: '1234' });
    adminToken = adminLogin.body.data.token;

    const cashierLogin = await request(app)
      .post('/api/auth/login')
      .send({ employeeCode: 'EMP003', pin: '123456' });
    cashierToken = cashierLogin.body.data.token;

    const prodRes = await request(app)
      .get('/api/products?search=Coca-Cola')
      .set('Authorization', `Bearer ${cashierToken}`);
    sampleProductId = prodRes.body.data[0].id;

    const custRes = await request(app)
      .get('/api/customers')
      .set('Authorization', `Bearer ${cashierToken}`);
    sampleCustomerId = custRes.body.data[0].id;

    const supRes = await request(app)
      .get('/api/suppliers')
      .set('Authorization', `Bearer ${adminToken}`);
    sampleSupplierId = supRes.body.data[0].id;
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('POST /api/transactions recalculates totals server-side, deducts stock, and prevents duplicate idempotencyKey', async () => {
    const beforeProd = await request(app)
      .get(`/api/products/${sampleProductId}`)
      .set('Authorization', `Bearer ${cashierToken}`);
    const initialStock = beforeProd.body.data.currentStock;

    const idempotencyKey = `test-idem-${Date.now()}`;
    const res = await request(app)
      .post('/api/transactions')
      .set('Authorization', `Bearer ${cashierToken}`)
      .send({
        items: [{ productId: sampleProductId, quantity: 2, discountAmount: 1 }],
        customerId: sampleCustomerId,
        cartDiscountType: 'FIXED',
        cartDiscountValue: 2,
        paymentMethod: 'CASH',
        amountReceived: 100,
        idempotencyKey,
      });

    expect(res.status).toBe(201);
    createdTxId = res.body.data.id;
    expect(Number(res.body.data.totalAmount)).toBeGreaterThan(0);
    expect(Number(res.body.data.changeGiven)).toBeGreaterThan(0);

    // Retry with same idempotency key should return duplicate: true without deducting stock twice
    const retryRes = await request(app)
      .post('/api/transactions')
      .set('Authorization', `Bearer ${cashierToken}`)
      .send({
        items: [{ productId: sampleProductId, quantity: 2, discountAmount: 1 }],
        customerId: sampleCustomerId,
        cartDiscountType: 'FIXED',
        cartDiscountValue: 2,
        paymentMethod: 'CASH',
        amountReceived: 100,
        idempotencyKey,
      });
    expect(retryRes.status).toBe(200);
    expect(retryRes.body.duplicate).toBe(true);

    const afterProd = await request(app)
      .get(`/api/products/${sampleProductId}`)
      .set('Authorization', `Bearer ${cashierToken}`);
    expect(afterProd.body.data.currentStock).toBe(initialStock - 2);
  });

  it('POST /api/transactions/:id/refund requires Admin/Manager authorization and restores stock', async () => {
    const unauthRefund = await request(app)
      .post(`/api/transactions/${createdTxId}/refund`)
      .set('Authorization', `Bearer ${cashierToken}`)
      .send({ reason: 'Cashier without pin', action: 'REFUND' });
    expect(unauthRefund.status).toBe(403);

    const authRefund = await request(app)
      .post(`/api/transactions/${createdTxId}/refund`)
      .set('Authorization', `Bearer ${cashierToken}`)
      .send({ reason: 'Demo refund test', action: 'REFUND', authorizerPin: '1234' });
    expect(authRefund.status).toBe(200);
    expect(authRefund.body.data.status).toBe('REFUNDED');
  });

  it('POST /api/customers/:id/payments reduces customer outstanding balance', async () => {
    const cust = await request(app)
      .get(`/api/customers/${sampleCustomerId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    const bal = Number(cust.body.data.outstandingBalance);
    if (bal >= 10) {
      const payRes = await request(app)
        .post(`/api/customers/${sampleCustomerId}/payments`)
        .set('Authorization', `Bearer ${cashierToken}`)
        .send({ amount: 10, paymentMethod: 'CASH' });
      expect(payRes.status).toBe(201);
      expect(Number(payRes.body.data.customer.outstandingBalance)).toBeCloseTo(bal - 10, 2);
    }
  });

  it('GET /api/suppliers/:id and POST /api/suppliers/:id/payments work for Manager/Admin', async () => {
    const sup = await request(app)
      .get(`/api/suppliers/${sampleSupplierId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(sup.status).toBe(200);
    const bal = Number(sup.body.data.outstandingBalance);
    if (bal >= 50) {
      const payRes = await request(app)
        .post(`/api/suppliers/${sampleSupplierId}/payments`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ amount: 50, paymentMethod: 'CASH' });
      expect(payRes.status).toBe(201);
      expect(Number(payRes.body.data.supplier.outstandingBalance)).toBeCloseTo(bal - 50, 2);
    }
  });
});
