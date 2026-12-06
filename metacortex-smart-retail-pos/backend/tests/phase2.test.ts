import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/index';
import { prisma } from '../src/lib/prisma';

const app = createApp();

describe('Phase 2: Dashboard, Categories, Products & Inventory', () => {
  let adminToken = '';
  let cashierToken = '';
  let firstCategoryId = '';
  let createdProductId = '';

  beforeAll(async () => {
    const adminLogin = await request(app)
      .post('/api/auth/login')
      .send({ employeeCode: 'EMP001', pin: '1234' });
    adminToken = adminLogin.body.data.token;

    const cashierLogin = await request(app)
      .post('/api/auth/login')
      .send({ employeeCode: 'EMP003', pin: '123456' });
    cashierToken = cashierLogin.body.data.token;
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('GET /api/dashboard allows ADMIN and blocks CASHIER', async () => {
    const forbidden = await request(app)
      .get('/api/dashboard')
      .set('Authorization', `Bearer ${cashierToken}`);
    expect(forbidden.status).toBe(403);

    const res = await request(app)
      .get('/api/dashboard')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(200);
    expect(res.body.data.summary.totalProducts).toBeGreaterThanOrEqual(30);
    expect(res.body.data.summary.totalCustomers).toBeGreaterThanOrEqual(10);
    expect(res.body.data.charts.dailySales.length).toBeGreaterThan(0);
    expect(res.body.data.lists.lowStockAlerts.length).toBeGreaterThan(0);
  });

  it('GET /api/categories and GET /api/products return seeded catalog', async () => {
    const catRes = await request(app)
      .get('/api/categories')
      .set('Authorization', `Bearer ${cashierToken}`);
    expect(catRes.status).toBe(200);
    expect(catRes.body.data.length).toBe(6);
    firstCategoryId = catRes.body.data[0].id;

    const prodRes = await request(app)
      .get('/api/products?search=Coca-Cola')
      .set('Authorization', `Bearer ${cashierToken}`);
    expect(prodRes.status).toBe(200);
    expect(prodRes.body.data.length).toBeGreaterThanOrEqual(1);
  });

  it('POST /api/products creates a product and logs initial stock movement', async () => {
    const res = await request(app)
      .post('/api/products')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Demo Test Biscuit Pack',
        sku: 'TST-999',
        barcode: '6009999999999',
        categoryId: firstCategoryId,
        purchasePrice: 10,
        sellingPrice: 15,
        taxPercent: 15,
        currentStock: 10,
        minStock: 3,
        unit: 'pack',
      });
    expect(res.status).toBe(201);
    createdProductId = res.body.data.id;
    expect(res.body.data.currentStock).toBe(10);
  });

  it('POST /api/inventory/adjust prevents negative stock and allows valid stock-in', async () => {
    const negRes = await request(app)
      .post('/api/inventory/adjust')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        productId: createdProductId,
        type: 'STOCK_OUT',
        quantity: 20,
        reason: 'Attempt excessive removal',
      });
    expect(negRes.status).toBe(400);
    expect(negRes.body.error.code).toBe('NEGATIVE_STOCK_PREVENTED');

    const inRes = await request(app)
      .post('/api/inventory/adjust')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        productId: createdProductId,
        type: 'STOCK_IN',
        quantity: 5,
        reason: 'Demo restock verification',
      });
    expect(inRes.status).toBe(200);
    expect(inRes.body.data.updatedProduct.currentStock).toBe(15);

    // Cleanup test product
    const delRes = await request(app)
      .delete(`/api/products/${createdProductId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(delRes.status).toBe(200);
  });

  it('GET /api/inventory/valuation computes inventory cost and retail valuation', async () => {
    const res = await request(app)
      .get('/api/inventory/valuation')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(200);
    expect(res.body.data.summary.totalCostValue).toBeGreaterThan(0);
    expect(res.body.data.summary.totalRetailValue).toBeGreaterThan(
      res.body.data.summary.totalCostValue
    );
  });
});
