import { defineConfig } from '@playwright/test';

try { process.loadEnvFile('.env'); } catch { /* optional */ }
const testDb = process.env.TEST_DATABASE_URL;
if (!testDb) throw new Error('TEST_DATABASE_URL is required for e2e tests (see .env.example).');
// The e2e stack runs on its own ports against the TEST database, never the dev one.
process.env.DATABASE_URL = testDb;

import { tmpdir } from 'node:os';
import path from 'node:path';

// Throwaway upload folder for e2e (emptied in global-setup); never backend/uploads.
export const E2E_UPLOAD_DIR = path.join(tmpdir(), 'order-console-e2e-uploads');
process.env.E2E_UPLOAD_DIR = E2E_UPLOAD_DIR;

const API_PORT = 4100;
const WEB_PORT = 5174;

export default defineConfig({
  testDir: './e2e',
  workers: 1,
  fullyParallel: false,
  reporter: [['list']],
  globalSetup: './e2e/global-setup.ts',
  use: { baseURL: `http://127.0.0.1:${WEB_PORT}`, headless: true, trace: 'retain-on-failure', viewport: { width: 1280, height: 800 } },
  webServer: [
    {
      command: 'npm run start -w backend',
      url: `http://127.0.0.1:${API_PORT}/api/health`,
      env: { PORT: String(API_PORT), DATABASE_URL: testDb, UPLOAD_DIR: E2E_UPLOAD_DIR, CORS_ORIGIN: `http://127.0.0.1:${WEB_PORT}` },
      reuseExistingServer: false,
      timeout: 60_000,
    },
    {
      command: `npm run dev -w frontend -- --port ${WEB_PORT} --strictPort`,
      url: `http://127.0.0.1:${WEB_PORT}`,
      env: { VITE_API_PROXY_TARGET: `http://127.0.0.1:${API_PORT}` },
      reuseExistingServer: false,
      timeout: 60_000,
    },
  ],
});
