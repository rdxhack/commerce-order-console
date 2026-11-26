import { randomUUID } from 'node:crypto';
import { beforeEach, afterAll, describe, expect, it } from 'vitest';
import { PrismaClient } from '@prisma/client';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { prisma } from '../src/db.js';
import { api, defaultCustomerId, placeOrder, productBySku, resetDb, stockOf } from './helpers.js';

let CID = '';
beforeEach(async () => {
  await resetDb();
  CID = await defaultCustomerId();
});
afterAll(() => prisma.$disconnect());

const orderCounts = async () => ({ orders: await prisma.order.count(), items: await prisma.orderItem.count(), history: await prisma.orderStatusHistory.count() });
const setStatus = (id: string, status: string) => api().patch(`/api/orders/${id}/status`).send({ status });
const cancel = (id: string) => api().post(`/api/orders/${id}/cancel`);

describe('seed', () => {
  it('seeds the six catalogue products and re-seeding never resets live stock', async () => {
    const res = await api().get('/api/products');
    expect(res.body.data.map((p: any) => [p.sku, p.price, p.stockQuantity])).toEqual([
      ['PROD-A', '799.00', 5], ['PROD-B', '2499.00', 0], ['PROD-C', '399.00', 20],
      ['PROD-D', '1299.00', 8], ['PROD-E', '1999.00', 12], ['PROD-F', '1599.00', 6],
    ]);
    await placeOrder([{ sku: 'PROD-A', quantity: 2 }]);
    const { seedCatalogue } = await import('../prisma/seed.js');
    await seedCatalogue(prisma);
    expect(await stockOf('PROD-A')).toBe(3);
  });
  it('reports stock status per the business thresholds', async () => {
    const byStatus = Object.fromEntries((await api().get('/api/products')).body.data.map((p: any) => [p.sku, p.stockStatus]));
    expect(byStatus).toMatchObject({ 'PROD-A': 'LOW_STOCK', 'PROD-B': 'OUT_OF_STOCK', 'PROD-C': 'IN_STOCK' });
  });
});

describe('products API pagination', () => {
  it('returns pagination metadata with the default page size (12)', async () => {
    const res = await api().get('/api/products');
    expect(res.body.data).toHaveLength(6);
    expect(res.body.pagination).toEqual({ page: 1, limit: 12, total: 6, totalPages: 1 });
  });

  it('pages through the catalogue in SKU order without gaps or overlap', async () => {
    const pages = [];
    for (const page of [1, 2, 3]) {
      const res = await api().get(`/api/products?page=${page}&limit=2`);
      expect(res.body.pagination).toEqual({ page, limit: 2, total: 6, totalPages: 3 });
      pages.push(...res.body.data.map((p: any) => p.sku));
    }
    expect(pages).toEqual(['PROD-A', 'PROD-B', 'PROD-C', 'PROD-D', 'PROD-E', 'PROD-F']);
    expect((await api().get('/api/products?page=4&limit=2')).body.data).toEqual([]); // past the end: empty, not an error
  });

  it('applies search before paginating, so totals reflect the filter', async () => {
    const res = await api().get('/api/products?search=prod-&limit=4&page=2');
    expect(res.body.pagination).toEqual({ page: 2, limit: 4, total: 6, totalPages: 2 });
    expect(res.body.data.map((p: any) => p.sku)).toEqual(['PROD-E', 'PROD-F']);
    expect((await api().get('/api/products?search=mouse')).body.pagination.total).toBe(1);
  });

  it('excludes archived products from the totals', async () => {
    const a = await productBySku('PROD-A');
    await placeOrder([{ sku: 'PROD-A', quantity: 1 }]);
    await api().delete(`/api/products/${a.id}`); // has order history -> archived
    expect((await api().get('/api/products')).body.pagination.total).toBe(5);
  });

  it.each(['page=0', 'page=-1', 'page=abc', 'limit=0', 'limit=101'])('rejects %s with 400', async (q) => {
    const res = await api().get(`/api/products?${q}`);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });
});

describe('products API', () => {
  it('searches by name or SKU, case-insensitively', async () => {
    expect((await api().get('/api/products?search=mouse')).body.data).toHaveLength(1);
    expect((await api().get('/api/products?search=prod-d')).body.data[0].name).toBe('Laptop Stand');
  });
  it('returns one product, 404 for unknown and 400 for malformed ids', async () => {
    const p = await productBySku('PROD-C');
    expect((await api().get(`/api/products/${p.id}`)).body.data.stockQuantity).toBe(20);
    expect((await api().get(`/api/products/${randomUUID()}`)).status).toBe(404);
    expect((await api().get('/api/products/not-a-uuid')).status).toBe(400);
  });
});

describe('order placement', () => {
  it('Scenario 1: places an order, deducts stock and stores totals + price snapshot + history', async () => {
    const res = await placeOrder([{ sku: 'PROD-A', quantity: 2 }]);
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({ orderReference: 'ORD-000001', status: 'PLACED', totalAmount: '1598.00', itemCount: 2 });
    expect(res.body.data.items[0]).toMatchObject({ sku: 'PROD-A', unitPrice: '799.00', lineTotal: '1598.00', quantity: 2 });
    expect(res.body.data.history).toEqual([expect.objectContaining({ fromStatus: null, toStatus: 'PLACED' })]);
    expect(await stockOf('PROD-A')).toBe(3);
    const list = await api().get('/api/orders');
    expect(list.body.data.map((o: any) => o.orderReference)).toEqual(['ORD-000001']);
  });

  it('places a multi-item order with the correct total (799x2 + 399x3 = 2795)', async () => {
    const res = await placeOrder([{ sku: 'PROD-A', quantity: 2 }, { sku: 'PROD-C', quantity: 3 }]);
    expect(res.status).toBe(201);
    expect(res.body.data.totalAmount).toBe('2795.00');
    expect(res.body.data.items).toHaveLength(2);
    expect(await stockOf('PROD-A')).toBe(3);
    expect(await stockOf('PROD-C')).toBe(17);
  });

  it('Scenario 2 / UC-08: rejects a multi-item order atomically when any item lacks stock', async () => {
    const res = await placeOrder([{ sku: 'PROD-A', quantity: 2 }, { sku: 'PROD-B', quantity: 1 }]);
    expect(res.status).toBe(409);
    expect(res.body).toEqual({
      success: false,
      error: { code: 'INSUFFICIENT_STOCK', message: 'Insufficient stock for Mechanical Keyboard', details: expect.objectContaining({ sku: 'PROD-B', requested: 1, available: 0 }) },
    });
    expect(await stockOf('PROD-A')).toBe(5);
    expect(await stockOf('PROD-B')).toBe(0);
    expect(await orderCounts()).toEqual({ orders: 0, items: 0, history: 0 });
  });

  it('rolls back everything if the transaction fails after items were written', async () => {
    // Force a failure late in the transaction: the DB CHECK constraint rejects negative stock
    // even if the application-level check were bypassed.
    await expect(prisma.product.update({ where: { sku: 'PROD-A' }, data: { stockQuantity: -1 } })).rejects.toThrow();
    expect(await stockOf('PROD-A')).toBe(5);
  });

  it('rejects the whole order when a product does not exist (404) and changes nothing', async () => {
    const p = await productBySku('PROD-A');
    const res = await api().post('/api/orders').send({ customerId: CID, items: [{ productId: p.id, quantity: 1 }, { productId: randomUUID(), quantity: 1 }] });
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('PRODUCT_NOT_FOUND');
    expect(await stockOf('PROD-A')).toBe(5);
    expect(await orderCounts()).toEqual({ orders: 0, items: 0, history: 0 });
  });

  it.each([
    ['zero quantity', 0], ['negative quantity', -3], ['fractional quantity', 1.5], ['string quantity', '2'],
  ])('rejects %s with 400 and no side effects', async (_label, quantity) => {
    const p = await productBySku('PROD-A');
    const res = await api().post('/api/orders').send({ customerId: CID, items: [{ productId: p.id, quantity }] });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(await stockOf('PROD-A')).toBe(5);
    expect(await orderCounts()).toEqual({ orders: 0, items: 0, history: 0 });
  });

  it('rejects empty carts, malformed ids and invalid JSON', async () => {
    expect((await api().post('/api/orders').send({ customerId: CID, items: [] })).status).toBe(400);
    expect((await api().post('/api/orders').send({})).status).toBe(400);
    expect((await api().post('/api/orders').send({ customerId: CID, items: [{ productId: 'abc', quantity: 1 }] })).status).toBe(400);
    const bad = await api().post('/api/orders').set('Content-Type', 'application/json').send('{"items": [');
    expect(bad.status).toBe(400);
    expect(bad.body.error.code).toBe('INVALID_JSON');
  });

  it('merges duplicate product lines into one order item', async () => {
    const p = await productBySku('PROD-A');
    const res = await api().post('/api/orders').send({ customerId: CID, items: [{ productId: p.id, quantity: 2 }, { productId: p.id, quantity: 1 }] });
    expect(res.status).toBe(201);
    expect(res.body.data.items).toHaveLength(1);
    expect(res.body.data.items[0].quantity).toBe(3);
    expect(res.body.data.totalAmount).toBe('2397.00');
    expect(await stockOf('PROD-A')).toBe(2);
  });

  it('merged duplicates still respect stock (3 + 3 > 5)', async () => {
    const p = await productBySku('PROD-A');
    const res = await api().post('/api/orders').send({ customerId: CID, items: [{ productId: p.id, quantity: 3 }, { productId: p.id, quantity: 3 }] });
    expect(res.status).toBe(409);
    expect(await stockOf('PROD-A')).toBe(5);
  });

  it('ignores client-supplied prices and totals (server-side pricing)', async () => {
    const p = await productBySku('PROD-A');
    const res = await api().post('/api/orders').send({ customerId: CID, totalAmount: '1.00', items: [{ productId: p.id, quantity: 2, price: '1.00', unitPrice: 1, lineTotal: 2 }] });
    expect(res.status).toBe(201);
    expect(res.body.data.totalAmount).toBe('1598.00');
    expect(res.body.data.items[0].unitPrice).toBe('799.00');
  });

  it('keeps historical totals when the catalogue price later changes', async () => {
    const created = await placeOrder([{ sku: 'PROD-A', quantity: 2 }]);
    await prisma.product.update({ where: { sku: 'PROD-A' }, data: { price: '999.00' } });
    const res = await api().get(`/api/orders/${created.body.data.id}`);
    expect(res.body.data.totalAmount).toBe('1598.00');
    expect(res.body.data.items[0].unitPrice).toBe('799.00');
  });

  it('generates sequential, unique references', async () => {
    const refs = [];
    for (let i = 0; i < 3; i++) refs.push((await placeOrder([{ sku: 'PROD-C', quantity: 1 }])).body.data.orderReference);
    expect(refs).toEqual(['ORD-000001', 'ORD-000002', 'ORD-000003']);
  });
});

describe('fulfilment state machine', () => {
  it('Scenario 3: PLACED -> PACKED -> SHIPPED with history and no extra stock change', async () => {
    const { id } = (await placeOrder([{ sku: 'PROD-A', quantity: 2 }])).body.data;
    const packed = await setStatus(id, 'PACKED');
    expect(packed.status).toBe(200);
    expect(packed.body.data.status).toBe('PACKED');
    expect(packed.body.data.packedAt).toBeTruthy();
    expect(await stockOf('PROD-A')).toBe(3);
    const shipped = await setStatus(id, 'SHIPPED');
    expect(shipped.body.data).toMatchObject({ status: 'SHIPPED', allowedTransitions: [] });
    expect(shipped.body.data.shippedAt).toBeTruthy();
    expect(await stockOf('PROD-A')).toBe(3);
    expect(shipped.body.data.history.map((h: any) => [h.fromStatus, h.toStatus])).toEqual([[null, 'PLACED'], ['PLACED', 'PACKED'], ['PACKED', 'SHIPPED']]);
  });

  it('Scenario 4: PLACED -> SHIPPED is 409 and leaves status and history untouched', async () => {
    const { id } = (await placeOrder([{ sku: 'PROD-A', quantity: 1 }])).body.data;
    const res = await setStatus(id, 'SHIPPED');
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('INVALID_STATUS_TRANSITION');
    const after = (await api().get(`/api/orders/${id}`)).body.data;
    expect(after.status).toBe('PLACED');
    expect(after.history).toHaveLength(1);
  });

  it('rejects backwards moves, PLACED as a target, and unknown statuses', async () => {
    const { id } = (await placeOrder([{ sku: 'PROD-A', quantity: 1 }])).body.data;
    await setStatus(id, 'PACKED');
    expect((await setStatus(id, 'PLACED')).status).toBe(409);
    expect((await setStatus(id, 'BOGUS')).status).toBe(400);
    expect((await api().patch(`/api/orders/${randomUUID()}/status`).send({ status: 'PACKED' })).status).toBe(404);
  });

  it('repeating the current status is a no-op without extra history', async () => {
    const { id } = (await placeOrder([{ sku: 'PROD-A', quantity: 1 }])).body.data;
    await setStatus(id, 'PACKED');
    const again = await setStatus(id, 'PACKED');
    expect(again.status).toBe(200);
    expect(again.body.changed).toBe(false);
    expect(again.body.data.history).toHaveLength(2);
  });

  it('Scenario 5: cancelling a PLACED order restores stock', async () => {
    const { id } = (await placeOrder([{ sku: 'PROD-A', quantity: 2 }, { sku: 'PROD-C', quantity: 4 }])).body.data;
    const res = await cancel(id);
    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe('CANCELLED');
    expect(res.body.data.cancelledAt).toBeTruthy();
    expect(await stockOf('PROD-A')).toBe(5);
    expect(await stockOf('PROD-C')).toBe(20);
  });

  it('Scenario 6: cancelling a PACKED order restores stock exactly once', async () => {
    const { id } = (await placeOrder([{ sku: 'PROD-A', quantity: 2 }])).body.data;
    await setStatus(id, 'PACKED');
    expect((await cancel(id)).status).toBe(200);
    expect(await stockOf('PROD-A')).toBe(5);
  });

  it('PATCH status=CANCELLED uses the same safe cancellation path', async () => {
    const { id } = (await placeOrder([{ sku: 'PROD-A', quantity: 2 }])).body.data;
    expect((await setStatus(id, 'CANCELLED')).body.data.status).toBe('CANCELLED');
    expect((await setStatus(id, 'CANCELLED')).body.changed).toBe(false);
    expect(await stockOf('PROD-A')).toBe(5);
  });

  it('Scenario 7 / UC-09: repeated cancellation is a no-op (no extra stock or history)', async () => {
    const { id } = (await placeOrder([{ sku: 'PROD-A', quantity: 2 }])).body.data;
    expect(await stockOf('PROD-A')).toBe(3);
    const first = await cancel(id);
    expect(first.body.changed).toBe(true);
    expect(await stockOf('PROD-A')).toBe(5);
    const second = await cancel(id);
    expect(second.status).toBe(200);
    expect(second.body.changed).toBe(false);
    expect(await stockOf('PROD-A')).toBe(5);
    expect(second.body.data.history.filter((h: any) => h.toStatus === 'CANCELLED')).toHaveLength(1);
  });

  it('Scenario 8: cancelling a SHIPPED order is rejected and changes nothing', async () => {
    const { id } = (await placeOrder([{ sku: 'PROD-A', quantity: 2 }])).body.data;
    await setStatus(id, 'PACKED');
    await setStatus(id, 'SHIPPED');
    const res = await cancel(id);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('ORDER_NOT_CANCELLABLE');
    expect((await api().get(`/api/orders/${id}`)).body.data.status).toBe('SHIPPED');
    expect(await stockOf('PROD-A')).toBe(3);
  });

  it('a CANCELLED order cannot move to another status', async () => {
    const { id } = (await placeOrder([{ sku: 'PROD-A', quantity: 1 }])).body.data;
    await cancel(id);
    expect((await setStatus(id, 'PACKED')).status).toBe(409);
  });
});

describe('concurrency', () => {
  it('Scenario 9 / UC-10: simultaneous 4 + 3 units of a 5-unit product -> exactly one succeeds', async () => {
    const p = await productBySku('PROD-A');
    const [a, b] = await Promise.all([
      api().post('/api/orders').send({ customerId: CID, items: [{ productId: p.id, quantity: 4 }] }),
      api().post('/api/orders').send({ customerId: CID, items: [{ productId: p.id, quantity: 3 }] }),
    ]);
    expect([a.status, b.status].sort()).toEqual([201, 409]);
    const loser = a.status === 409 ? a : b;
    expect(loser.body.error.code).toBe('INSUFFICIENT_STOCK');
    const winnerQty = a.status === 201 ? 4 : 3;
    expect(await stockOf('PROD-A')).toBe(5 - winnerQty);
    expect(await orderCounts()).toMatchObject({ orders: 1, items: 1, history: 1 });
  });

  it('many parallel buyers never oversell (20 x 1 unit against 5 in stock)', async () => {
    const p = await productBySku('PROD-A');
    const results = await Promise.all(Array.from({ length: 20 }, () => api().post('/api/orders').send({ customerId: CID, items: [{ productId: p.id, quantity: 1 }] })));
    expect(results.filter((r) => r.status === 201)).toHaveLength(5);
    expect(results.filter((r) => r.status === 409)).toHaveLength(15);
    expect(await stockOf('PROD-A')).toBe(0);
    expect(await prisma.order.count()).toBe(5);
  });

  it('opposite-order multi-product requests do not deadlock', async () => {
    const [a, c] = [await productBySku('PROD-A'), await productBySku('PROD-C')];
    const reqs = Array.from({ length: 10 }, (_, i) =>
      api().post('/api/orders').send({ customerId: CID, items: i % 2 ? [{ productId: a.id, quantity: 1 }, { productId: c.id, quantity: 1 }] : [{ productId: c.id, quantity: 1 }, { productId: a.id, quantity: 1 }] }),
    );
    const results = await Promise.all(reqs);
    expect(results.filter((r) => r.status === 500)).toHaveLength(0);
    expect(results.filter((r) => r.status === 201)).toHaveLength(5);
    expect(await stockOf('PROD-A')).toBe(0);
    expect(await stockOf('PROD-C')).toBe(15);
  });

  it('UC-09: concurrent cancellations restore stock exactly once', async () => {
    const { id } = (await placeOrder([{ sku: 'PROD-A', quantity: 2 }])).body.data;
    const results = await Promise.all(Array.from({ length: 8 }, () => cancel(id)));
    expect(results.every((r) => r.status === 200)).toBe(true);
    expect(results.filter((r) => r.body.changed === true)).toHaveLength(1);
    expect(await stockOf('PROD-A')).toBe(5);
    expect(await prisma.orderStatusHistory.count({ where: { orderId: id, toStatus: 'CANCELLED' } })).toBe(1);
  });

  it('cancel racing with pack never leaves inconsistent state', async () => {
    const { id } = (await placeOrder([{ sku: 'PROD-A', quantity: 2 }])).body.data;
    const [pack, cx] = await Promise.all([setStatus(id, 'PACKED'), cancel(id)]);
    expect(pack.status).toBeLessThan(500);
    expect(cx.status).toBeLessThan(500);
    expect((await api().get(`/api/orders/${id}`)).body.data.status).toBe('CANCELLED');
    expect(await stockOf('PROD-A')).toBe(5);
  });
});

describe('persistence (Scenario 10)', () => {
  it('orders, stock and history survive a full client/app restart', async () => {
    const { id } = (await placeOrder([{ sku: 'PROD-A', quantity: 2 }])).body.data;
    await setStatus(id, 'PACKED');
    await prisma.$disconnect(); // simulate process shutdown

    const freshPrisma = new PrismaClient();
    try {
      const restarted = request(createApp()); // new app instance, same database
      const res = await restarted.get(`/api/orders/${id}`);
      expect(res.body.data.status).toBe('PACKED');
      expect(res.body.data.history).toHaveLength(2);
      expect((await freshPrisma.product.findUniqueOrThrow({ where: { sku: 'PROD-A' } })).stockQuantity).toBe(3);
      const { seedCatalogue } = await import('../prisma/seed.js');
      await seedCatalogue(freshPrisma); // re-running seed must not reset business data
      expect((await freshPrisma.product.findUniqueOrThrow({ where: { sku: 'PROD-A' } })).stockQuantity).toBe(3);
      expect(await freshPrisma.order.count()).toBe(1);
    } finally {
      await freshPrisma.$disconnect();
    }
  });
});

describe('order listing, search and filters', () => {
  async function seedOrders(n: number) {
    const ids: string[] = [];
    for (let i = 0; i < n; i++) ids.push((await placeOrder([{ sku: 'PROD-C', quantity: 1 }])).body.data.id);
    return ids;
  }

  it('lists newest first with pagination metadata', async () => {
    await seedOrders(5);
    const res = await api().get('/api/orders?page=1&limit=2');
    expect(res.body.data.map((o: any) => o.orderReference)).toEqual(['ORD-000005', 'ORD-000004']);
    expect(res.body.pagination).toEqual({ page: 1, limit: 2, total: 5, totalPages: 3 });
    const last = await api().get('/api/orders?page=3&limit=2');
    expect(last.body.data.map((o: any) => o.orderReference)).toEqual(['ORD-000001']);
  });

  it('searches partial references case-insensitively', async () => {
    await seedOrders(3);
    expect((await api().get('/api/orders?search=ord-000002')).body.data).toHaveLength(1);
    expect((await api().get('/api/orders?search=ORD-00000')).body.data).toHaveLength(3);
    const none = await api().get('/api/orders?search=NOPE');
    expect(none.body.data).toEqual([]);
    expect(none.body.pagination.total).toBe(0);
  });

  it('combines search with status filter', async () => {
    const ids = await seedOrders(3);
    await setStatus(ids[1]!, 'PACKED');
    await cancel(ids[2]!);
    expect((await api().get('/api/orders?status=PACKED')).body.data.map((o: any) => o.orderReference)).toEqual(['ORD-000002']);
    expect((await api().get('/api/orders?status=CANCELLED')).body.data).toHaveLength(1);
    expect((await api().get('/api/orders?status=ALL')).body.data).toHaveLength(3);
    expect((await api().get('/api/orders?search=ORD-00000&status=PACKED')).body.data).toHaveLength(1);
    expect((await api().get('/api/orders?search=ORD-000003&status=PACKED')).body.data).toHaveLength(0);
  });

  it('validates query params', async () => {
    expect((await api().get('/api/orders?status=WRONG')).status).toBe(400);
    expect((await api().get('/api/orders?page=0')).status).toBe(400);
    expect((await api().get('/api/orders?limit=1000')).status).toBe(400);
  });

  it('returns 404 JSON for unknown orders and routes, without leaking internals', async () => {
    const res = await api().get(`/api/orders/${randomUUID()}`);
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ success: false, error: { code: 'ORDER_NOT_FOUND', message: 'Order not found' } });
    expect((await api().get('/api/nope')).body.error.code).toBe('NOT_FOUND');
    expect((await api().get('/api/orders/xyz')).status).toBe(400);
  });
});

describe('dashboard', () => {
  it('derives counts, recent orders and low stock from live data', async () => {
    const a = (await placeOrder([{ sku: 'PROD-A', quantity: 1 }])).body.data.id;
    const b = (await placeOrder([{ sku: 'PROD-C', quantity: 1 }])).body.data.id;
    await placeOrder([{ sku: 'PROD-D', quantity: 1 }]);
    await setStatus(a, 'PACKED');
    await cancel(b);
    const { data } = (await api().get('/api/dashboard/summary')).body;
    expect(data.totalOrders).toBe(3);
    expect(data.statusCounts).toEqual({ PLACED: 1, PACKED: 1, SHIPPED: 0, CANCELLED: 1 });
    expect(data.recentOrders[0].orderReference).toBe('ORD-000003');
    expect(data.lowStockProducts.map((p: any) => p.sku)).toEqual(['PROD-A']); // A: 5 -> 4
    expect(data.outOfStockCount).toBe(1);
  });
});
