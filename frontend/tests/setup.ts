import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';

// jsdom lacks matchMedia (used by react-hot-toast)
Object.defineProperty(window, 'matchMedia', {
  writable: true,
  value: (query: string) => ({ matches: false, media: query, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false }),
});
afterEach(cleanup);

// Dates in the export tests are asserted in a fixed zone (IST, UTC+05:30) so results don't depend on the machine running them.
process.env.TZ = 'Asia/Kolkata';
