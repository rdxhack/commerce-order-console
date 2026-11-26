import { randomUUID } from 'node:crypto';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../src/db.js';
import { api, defaultCustomerId, placeOrder, productBySku, resetDb, stockOf } from './helpers.js';

let CID = '';
beforeEach(async () => {
  await resetDb();
  CID = await defaultCustomerId();
});
afterAll(() => prisma.$disconnect());

const newProduct = (over: Record<string, unknown> = {}) => ({ sku: 'PROD-X', name: 'Webcam', description: '1080p webcam', price: '2999.50', stockQuantity: 7, ...over });
const newCustomer = (over: Record<string, unknown> = {}) => ({ name: 'Asha Rao', email: 'Asha@Example.com', phone: '+91 98765 43210', addressLine1: '12 MG Road', addressLine2: 'Flat 4B', city: 'Pune', state: 'Maharashtra', postalCode: '411001', country: 'India', ...over });

describe('product management', () => {
  it('creates a product (201) that shows up in the catalogue with the right status', async () => {
    const res = await api().post('/api/products').send(newProduct());
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({ sku: 'PROD-X', name: 'Webcam', price: '2999.50', stockQuantity: 7, stockStatus: 'IN_STOCK' });
    const list = await api().get('/api/products?search=webcam');
    expect(list.body.data).toHaveLength(1);
  });

  it('accepts numeric prices and defaults the description', async () => {
    const res = await api().post('/api/products').send({ sku: 'P-2', name: 'Pen', price: 12.5, stockQuantity: 0 });
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({ price: '12.50', description: '', stockStatus: 'OUT_OF_STOCK' });
  });

  it.each([
    ['missing name', { name: '' }], ['negative price', { price: '-1' }], ['3 decimals', { price: '1.999' }], ['non-numeric price', { price: 'abc' }],
    ['negative stock', { stockQuantity: -1 }], ['fractional stock', { stockQuantity: 1.5 }], ['bad SKU chars', { sku: 'a b!' }], ['empty SKU', { sku: '  ' }],
  ])('rejects %s with 400', async (_l, over) => {
    const res = await api().post('/api/products').send(newProduct(over));
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(await prisma.product.count()).toBe(6);
  });

  it('rejects a duplicate SKU with 409 SKU_ALREADY_EXISTS', async () => {
    const res = await api().post('/api/products').send(newProduct({ sku: 'PROD-A' }));
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('SKU_ALREADY_EXISTS');
  });

  it('updates fields and stock, and keeps historical order prices unchanged', async () => {
    const order = (await placeOrder([{ sku: 'PROD-A', quantity: 2 }])).body.data;
    const p = await productBySku('PROD-A');
    const res = await api().patch(`/api/products/${p.id}`).send({ price: '899', name: 'Wireless Mouse v2', stockQuantity: 40 });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ price: '899.00', name: 'Wireless Mouse v2', stockQuantity: 40 });
    const after = (await api().get(`/api/orders/${order.id}`)).body.data;
    expect(after.totalAmount).toBe('1598.00');
    expect(after.items[0]).toMatchObject({ unitPrice: '799.00', productName: 'Wireless Mouse' });
    const next = await placeOrder([{ sku: 'PROD-A', quantity: 1 }]);
    expect(next.body.data.totalAmount).toBe('899.00'); // new orders use the new price
  });

  it('PATCH validates input, conflicts on SKU, and 404s for unknown ids', async () => {
    const p = await productBySku('PROD-A');
    expect((await api().patch(`/api/products/${p.id}`).send({})).status).toBe(400);
    expect((await api().patch(`/api/products/${p.id}`).send({ stockQuantity: -5 })).status).toBe(400);
    expect((await api().patch(`/api/products/${p.id}`).send({ sku: 'PROD-C' })).body.error.code).toBe('SKU_ALREADY_EXISTS');
    expect((await api().patch(`/api/products/${randomUUID()}`).send({ name: 'x' })).status).toBe(404);
    expect(await stockOf('PROD-A')).toBe(5);
  });

  it('hard-deletes a never-ordered product and frees its SKU', async () => {
    const id = (await api().post('/api/products').send(newProduct())).body.data.id;
    const res = await api().delete(`/api/products/${id}`);
    expect(res.status).toBe(200);
    expect(res.body.data.result).toBe('DELETED');
    expect(await prisma.product.count({ where: { sku: 'PROD-X' } })).toBe(0);
    expect((await api().post('/api/products').send(newProduct())).status).toBe(201);
    expect((await api().delete(`/api/products/${id}`)).status).toBe(404);
  });

  it('archives a product with order history: hidden, unorderable, but old orders and cancellation still work', async () => {
    const order = (await placeOrder([{ sku: 'PROD-A', quantity: 2 }])).body.data;
    const p = await productBySku('PROD-A');
    const res = await api().delete(`/api/products/${p.id}`);
    expect(res.body.data.result).toBe('ARCHIVED');

    expect((await api().get('/api/products')).body.data.map((x: any) => x.sku)).not.toContain('PROD-A');
    expect((await api().get(`/api/products/${p.id}`)).status).toBe(404);
    expect((await api().patch(`/api/products/${p.id}`).send({ name: 'x' })).status).toBe(404);
    const blocked = await api().post('/api/orders').send({ customerId: CID, items: [{ productId: p.id, quantity: 1 }] });
    expect(blocked.status).toBe(404);
    expect(blocked.body.error.code).toBe('PRODUCT_NOT_FOUND');

    expect((await api().get(`/api/orders/${order.id}`)).body.data.items[0].productName).toBe('Wireless Mouse');
    const cancel = await api().post(`/api/orders/${order.id}/cancel`);
    expect(cancel.status).toBe(200);
    expect(await stockOf('PROD-A')).toBe(5); // stock still restored on the archived row
    const dash = (await api().get('/api/dashboard/summary')).body.data;
    expect(dash.lowStockProducts.map((x: any) => x.sku)).not.toContain('PROD-A');
  });

  it('a multi-item order containing an archived product is rejected without side effects', async () => {
    const c = await productBySku('PROD-C');
    const d = await productBySku('PROD-D');
    await placeOrder([{ sku: 'PROD-D', quantity: 1 }]); // gives D history so delete archives
    await api().delete(`/api/products/${d.id}`);
    const res = await api().post('/api/orders').send({ customerId: CID, items: [{ productId: c.id, quantity: 1 }, { productId: d.id, quantity: 1 }] });
    expect(res.status).toBe(404);
    expect(await stockOf('PROD-C')).toBe(20);
    expect(await prisma.order.count()).toBe(1);
  });
});

describe('customer management', () => {
  beforeEach(async () => { await prisma.customer.deleteMany(); }); // start from an empty customer table (no orders exist yet)

  it('creates, normalises (lowercase email), fetches and lists customers', async () => {
    const res = await api().post('/api/customers').send(newCustomer());
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({ name: 'Asha Rao', email: 'asha@example.com', orderCount: 0, addressLine1: '12 MG Road', city: 'Pune', state: 'Maharashtra', postalCode: '411001', country: 'India' });
    expect((await api().get(`/api/customers/${res.body.data.id}`)).body.data.email).toBe('asha@example.com');
    await api().post('/api/customers').send(newCustomer({ name: 'Bala', email: 'bala@example.com', phone: '', addressLine1: '', addressLine2: '  ', city: '', state: '', postalCode: '', country: '' }));
    const list = await api().get('/api/customers?limit=1&page=2');
    expect(list.body.pagination).toEqual({ page: 2, limit: 1, total: 2, totalPages: 2 });
    expect((await api().get('/api/customers?search=BALA')).body.data[0]).toMatchObject({ name: 'Bala', phone: null, addressLine1: null, addressLine2: null, city: null, postalCode: null, country: null });
    expect((await api().get('/api/customers?search=example.com')).body.data).toHaveLength(2);
  });

  it.each([
    ['empty name', { name: ' ' }], ['bad email', { email: 'nope' }], ['bad phone', { phone: 'abc' }], ['bad postal code', { postalCode: '!!' }],
  ])('rejects %s with 400', async (_l, over) => {
    const res = await api().post('/api/customers').send(newCustomer(over));
    expect(res.status).toBe(400);
    expect(await prisma.customer.count()).toBe(0);
  });

  it('enforces unique emails case-insensitively on create and update', async () => {
    await api().post('/api/customers').send(newCustomer());
    expect((await api().post('/api/customers').send(newCustomer({ email: 'ASHA@example.com' }))).body.error.code).toBe('CUSTOMER_EMAIL_EXISTS');
    const other = (await api().post('/api/customers').send(newCustomer({ email: 'b@example.com' }))).body.data;
    const res = await api().patch(`/api/customers/${other.id}`).send({ email: 'asha@example.com' });
    expect(res.status).toBe(409);
  });

  it('updates a customer, validating input and 404ing unknown ids', async () => {
    const c = (await api().post('/api/customers').send(newCustomer())).body.data;
    const res = await api().patch(`/api/customers/${c.id}`).send({ name: 'Asha R.', phone: null });
    expect(res.body.data).toMatchObject({ name: 'Asha R.', phone: null, email: 'asha@example.com' });
    expect((await api().patch(`/api/customers/${c.id}`).send({})).status).toBe(400);
    expect((await api().patch(`/api/customers/${randomUUID()}`).send({ name: 'x' })).status).toBe(404);
  });

  it('deletes a customer without orders; 404 afterwards', async () => {
    const c = (await api().post('/api/customers').send(newCustomer())).body.data;
    expect((await api().delete(`/api/customers/${c.id}`)).status).toBe(200);
    expect((await api().get(`/api/customers/${c.id}`)).status).toBe(404);
    expect((await api().delete(`/api/customers/${c.id}`)).status).toBe(404);
  });

  it('attaches a customer to an order, shows them in lists/details, and filters by customer', async () => {
    const c = (await api().post('/api/customers').send(newCustomer())).body.data;
    const p = await productBySku('PROD-C');
    const created = await api().post('/api/orders').send({ customerId: c.id, items: [{ productId: p.id, quantity: 2 }] });
    expect(created.status).toBe(201);
    expect(created.body.data.customer).toEqual({ id: c.id, name: 'Asha Rao', email: 'asha@example.com' });
    expect(created.body.data.shippingAddress).toMatchObject({ name: 'Asha Rao', addressLine1: '12 MG Road', city: 'Pune', postalCode: '411001', phone: '+91 98765 43210' });
    await placeOrder([{ sku: 'PROD-C', quantity: 1 }]); // walk-in order
    expect((await api().get('/api/orders')).body.data.map((o: any) => o.customer?.name)).toEqual(['Test Buyer', 'Asha Rao']);
    expect((await api().get(`/api/orders?customerId=${c.id}`)).body.data).toHaveLength(1);
    expect((await api().get('/api/orders?search=asha')).body.data).toHaveLength(1);
    expect((await api().get(`/api/customers/${c.id}`)).body.data.orderCount).toBe(1);
  });

  it('refuses to delete a customer with orders (409) and keeps the order link', async () => {
    const c = (await api().post('/api/customers').send(newCustomer())).body.data;
    const p = await productBySku('PROD-C');
    const order = (await api().post('/api/orders').send({ customerId: c.id, items: [{ productId: p.id, quantity: 1 }] })).body.data;
    const res = await api().delete(`/api/customers/${c.id}`);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('CUSTOMER_HAS_ORDERS');
    expect((await api().get(`/api/orders/${order.id}`)).body.data.customer.id).toBe(c.id);
  });

  it('an order with an unknown customer is rejected atomically (stock untouched)', async () => {
    const p = await productBySku('PROD-C');
    const res = await api().post('/api/orders').send({ customerId: randomUUID(), items: [{ productId: p.id, quantity: 3 }] });
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('CUSTOMER_NOT_FOUND');
    expect(await stockOf('PROD-C')).toBe(20);
    expect(await prisma.order.count()).toBe(0);
    expect((await api().post('/api/orders').send({ customerId: 'bad', items: [{ productId: p.id, quantity: 1 }] })).status).toBe(400);
  });
});

describe('customer profile and shipping snapshot', () => {
  it('shows lifetime spend excluding cancelled orders', async () => {
    const c = (await api().post('/api/customers').send(newCustomer())).body.data;
    const a = await productBySku('PROD-C');
    const place = async (qty: number) => (await api().post('/api/orders').send({ customerId: c.id, items: [{ productId: a.id, quantity: qty }] })).body.data;
    await place(1);
    const second = await place(2);
    await api().post(`/api/orders/${second.id}/cancel`);
    const profile = (await api().get(`/api/customers/${c.id}`)).body.data;
    expect(profile).toMatchObject({ orderCount: 2, totalSpent: '399.00' });
    expect((await api().get(`/api/customers/${randomUUID()}`)).status).toBe(404);
  });

  it('keeps the original shipping address on past orders after the customer moves', async () => {
    const c = (await api().post('/api/customers').send(newCustomer())).body.data;
    const p = await productBySku('PROD-C');
    const order = (await api().post('/api/orders').send({ customerId: c.id, items: [{ productId: p.id, quantity: 1 }] })).body.data;
    await api().patch(`/api/customers/${c.id}`).send({ city: 'Mumbai', addressLine1: '99 Marine Drive', phone: '+91 90000 00000' });
    const after = (await api().get(`/api/orders/${order.id}`)).body.data;
    expect(after.shippingAddress).toMatchObject({ city: 'Pune', addressLine1: '12 MG Road', phone: '+91 98765 43210' });
    const next = (await api().post('/api/orders').send({ customerId: c.id, items: [{ productId: p.id, quantity: 1 }] })).body.data;
    expect(next.shippingAddress).toMatchObject({ city: 'Mumbai', addressLine1: '99 Marine Drive' });
  });

});

describe('customer is required to place an order', () => {
  it('rejects an order with no customer (400) and writes nothing', async () => {
    const p = await productBySku('PROD-C');
    for (const body of [{ items: [{ productId: p.id, quantity: 1 }] }, { customerId: null, items: [{ productId: p.id, quantity: 1 }] }, { customerId: '', items: [{ productId: p.id, quantity: 1 }] }]) {
      const res = await api().post('/api/orders').send(body);
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
      expect(res.body.error.message).toMatch(/customer/i);
    }
    expect(await stockOf('PROD-C')).toBe(20);
    expect(await prisma.order.count()).toBe(0);
  });

  it('rejects a customer without shipping details, naming what is missing, and writes nothing', async () => {
    const c = (await api().post('/api/customers').send({ name: 'No Address', email: 'noaddr@example.com' })).body.data;
    expect(c.missingShippingFields).toEqual(['phone', 'addressLine1', 'city', 'postalCode']);
    const p = await productBySku('PROD-C');
    const res = await api().post('/api/orders').send({ customerId: c.id, items: [{ productId: p.id, quantity: 2 }] });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('CUSTOMER_DETAILS_INCOMPLETE');
    expect(res.body.error.message).toContain('phone number');
    expect(res.body.error.details.missing).toEqual(['phone', 'addressLine1', 'city', 'postalCode']);
    expect(await stockOf('PROD-C')).toBe(20);
    expect(await prisma.order.count()).toBe(0);
  });

  it('accepts the same customer once the missing details are added', async () => {
    const c = (await api().post('/api/customers').send({ name: 'Later', email: 'later@example.com', phone: '9876543210' })).body.data;
    expect(c.missingShippingFields).toEqual(['addressLine1', 'city', 'postalCode']);
    const patched = await api().patch(`/api/customers/${c.id}`).send({ addressLine1: '5 New Rd', city: 'Delhi', postalCode: '110001' });
    expect(patched.body.data.missingShippingFields).toEqual([]);
    const res = await placeOrder([{ sku: 'PROD-C', quantity: 1 }], c.id);
    expect(res.status).toBe(201);
    expect(res.body.data.customer.name).toBe('Later');
    expect(res.body.data.shippingAddress).toMatchObject({ city: 'Delhi', phone: '9876543210' });
  });

  it('every new order has a customer and a shipping snapshot', async () => {
    const order = (await placeOrder([{ sku: 'PROD-C', quantity: 1 }])).body.data;
    expect(order.customer).toMatchObject({ name: 'Test Buyer' });
    expect(order.shippingAddress).toMatchObject({ addressLine1: '1 Test Street', city: 'Pune', postalCode: '411001' });
  });
});
