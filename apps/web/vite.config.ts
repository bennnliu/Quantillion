import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

// ui-lab.html and art-lab.html are dev-server pages only: the build input is index.html alone.
export default defineConfig({
  plugins: [react()],
  // Agents and tests that run side by side set their own: VITE_CACHE_DIR=node_modules/.vite-<task>
  ...(process.env.VITE_CACHE_DIR ? { cacheDir: process.env.VITE_CACHE_DIR } : {}),
  server: {
    port: 5173,
    proxy: { '/api': { target: 'http://localhost:8787' } },
  },
  build: {
    target: 'es2022',
    sourcemap: false,
    // The CSP allows fonts from 'self' only, so nothing may be inlined as a data: URL.
    assetsInlineLimit: 0,
  },
  test: {
    environment: 'jsdom',
    globals: true,
    css: false,
    passWithNoTests: true,
  },
});
