import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { defineConfig } from 'vitest/config';

try { process.loadEnvFile('../.env'); } catch { /* .env optional in CI */ }

const testUrl = process.env.TEST_DATABASE_URL;
if (!testUrl) throw new Error('TEST_DATABASE_URL is required to run backend tests (see .env.example).');

// Force the test DB for the main process (globalSetup) and the workers.
process.env.DATABASE_URL = testUrl;

// Uploaded files in tests go to a throwaway directory, never backend/uploads.
const uploadDir = mkdtempSync(path.join(tmpdir(), 'order-console-test-uploads-'));

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    globalSetup: ['tests/globalSetup.ts'],
    env: { DATABASE_URL: testUrl, UPLOAD_DIR: uploadDir },
    fileParallelism: false, // all files share one test database
    testTimeout: 30_000,
    hookTimeout: 60_000,
  },
});
