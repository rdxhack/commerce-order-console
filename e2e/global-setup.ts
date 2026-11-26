import { PrismaClient } from '@prisma/client';
import { execSync } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';
import { seedCatalogue } from '../backend/prisma/seed';

/** Migrates and resets the dedicated TEST database so every e2e run starts from the seed catalogue. */
export default async function globalSetup() {
  const url = process.env.DATABASE_URL ?? '';
  const dbName = new URL(url).pathname.slice(1);
  if (!dbName.endsWith('_test')) throw new Error(`Refusing to reset non-test database "${dbName}"`);
  if (process.env.E2E_UPLOAD_DIR) { rmSync(process.env.E2E_UPLOAD_DIR, { recursive: true, force: true }); mkdirSync(process.env.E2E_UPLOAD_DIR, { recursive: true }); }
  execSync('npx prisma migrate deploy', { cwd: 'backend', stdio: 'ignore', env: process.env });
  const prisma = new PrismaClient({ datasources: { db: { url } } });
  try {
    await prisma.$executeRawUnsafe('TRUNCATE order_status_history, order_items, orders, customers, products RESTART IDENTITY CASCADE');
    await prisma.$executeRawUnsafe('ALTER SEQUENCE order_reference_sequence RESTART WITH 1');
    await seedCatalogue(prisma);
  } finally {
    await prisma.$disconnect();
  }
}
