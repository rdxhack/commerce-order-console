import request from 'supertest';
import { prisma } from '../src/db.js';
import { app } from '../src/app.js';
import { seedCatalogue } from '../prisma/seed.js';

export const api = () => request(app);

/** Wipes ALL data in the (test-only) database and re-seeds the catalogue. */
export async function resetDb() {
  const dbName = new URL(process.env.DATABASE_URL ?? '').pathname.slice(1);
  if (!dbName.endsWith('_test')) throw new Error(`Refusing destructive reset on "${dbName}"`);
  await prisma.$executeRawUnsafe('TRUNCATE order_status_history, order_items, orders, customers, products RESTART IDENTITY CASCADE');
  await prisma.$executeRawUnsafe('ALTER SEQUENCE order_reference_sequence RESTART WITH 1');
  await seedCatalogue(prisma);
}

export async function productBySku(sku: string) {
  return prisma.product.findUniqueOrThrow({ where: { sku } });
}
export const stockOf = async (sku: string) => (await productBySku(sku)).stockQuantity;

/** A customer with complete shipping details, required by every order. */
export async function defaultCustomerId() {
  const c = await prisma.customer.upsert({
    where: { email: 'buyer@example.com' }, update: {},
    create: { name: 'Test Buyer', email: 'buyer@example.com', phone: '+91 90000 11111', addressLine1: '1 Test Street', city: 'Pune', state: 'Maharashtra', postalCode: '411001', country: 'India' },
  });
  return c.id;
}

export async function placeOrder(items: Array<{ sku: string; quantity: number }>, customerId?: string) {
  const body = { customerId: customerId ?? (await defaultCustomerId()), items: await Promise.all(items.map(async (i) => ({ productId: (await productBySku(i.sku)).id, quantity: i.quantity }))) };
  return api().post('/api/orders').send(body);
}
