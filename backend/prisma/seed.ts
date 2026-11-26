import { pathToFileURL } from 'node:url';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

export const SEED_PRODUCTS = [
  { sku: 'PROD-A', name: 'Wireless Mouse', price: '799.00', stockQuantity: 5, description: '2.4 GHz wireless optical mouse with silent clicks.' },
  { sku: 'PROD-B', name: 'Mechanical Keyboard', price: '2499.00', stockQuantity: 0, description: 'Hot-swappable tactile mechanical keyboard.' },
  { sku: 'PROD-C', name: 'USB-C Charging Cable', price: '399.00', stockQuantity: 20, description: '1.5 m braided USB-C fast-charging cable.' },
  { sku: 'PROD-D', name: 'Laptop Stand', price: '1299.00', stockQuantity: 8, description: 'Adjustable aluminium laptop stand.' },
  { sku: 'PROD-E', name: 'Bluetooth Headphones', price: '1999.00', stockQuantity: 12, description: 'Over-ear Bluetooth 5.3 headphones, 30h battery.' },
  { sku: 'PROD-F', name: 'Laptop Backpack', price: '1599.00', stockQuantity: 6, description: 'Water-resistant 15.6" laptop backpack.' },
];

/**
 * Idempotent: products are created only when their SKU is missing. Existing rows
 * (and therefore live stock and prices) are never modified by re-running the seed.
 */
export async function seedCatalogue(client: PrismaClient = prisma) {
  for (const product of SEED_PRODUCTS) {
    await client.product.upsert({ where: { sku: product.sku }, update: {}, create: product });
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  seedCatalogue()
    .then(async () => { console.log(`Seeded catalogue (${SEED_PRODUCTS.length} SKUs, existing rows untouched).`); await prisma.$disconnect(); })
    .catch(async (error) => { console.error(error); await prisma.$disconnect(); process.exit(1); });
}
