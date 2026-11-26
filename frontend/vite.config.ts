import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '..', '');
  return {
    plugins: [react()],
    envDir: '..',
    server: { port: 5173, strictPort: true, proxy: Object.fromEntries(['/api', '/uploads'].map((path) => [path, { target: env.VITE_API_PROXY_TARGET || 'http://127.0.0.1:4000', changeOrigin: true }])) },
    test: { environment: 'jsdom', globals: true, setupFiles: ['tests/setup.ts'], css: false },
  };
});
