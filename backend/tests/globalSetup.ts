import { execSync } from 'node:child_process';

export default function setup() {
  const url = process.env.DATABASE_URL ?? '';
  const dbName = new URL(url).pathname.slice(1);
  if (!dbName.endsWith('_test')) throw new Error(`Refusing to run tests against non-test database "${dbName}"`);
  execSync('npx prisma migrate deploy', { stdio: 'inherit', env: { ...process.env, DATABASE_URL: url } });
}
