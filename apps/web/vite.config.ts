import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';

/**
 * Writes dist/third-party-licenses.txt: the licence of every package the page is built from, fonts included, as MIT
 * and the OFL ask. The list is every runtime dependency of this app, followed through; the build fails without a text.
 */
function thirdPartyLicenses(): Plugin {
  const appDir = fileURLToPath(new URL('.', import.meta.url));
  const readPackage = (dir: string) => JSON.parse(readFileSync(path.join(dir, 'package.json'), 'utf8'));
  const locate = (name: string, from: string): string => {
    for (let dir = from; ; dir = path.dirname(dir)) {
      const found = path.join(dir, 'node_modules', name);
      if (existsSync(path.join(found, 'package.json'))) return found;
      if (dir === path.dirname(dir)) throw new Error(`Cannot find the package ${name}`);
    }
  };
  return {
    name: 'quantillion:third-party-licenses',
    apply: 'build',
    generateBundle() {
      const notices = new Map<string, string>();
      const seen = new Set<string>();
      const visit = (dir: string) => {
        for (const name of Object.keys(readPackage(dir).dependencies ?? {})) {
          const found = locate(name, dir);
          // Our own packages have no notice of their own, but their dependencies do.
          const own = name.startsWith('@quantillion/');
          const at = own ? path.join(appDir, '../../packages', name.split('/')[1]!) : found;
          if (seen.has(at)) continue;
          seen.add(at);
          if (!own) {
            const { version, license } = readPackage(at);
            const files = readdirSync(at).filter((file) => /^(licen[cs]e|notice|copying)/i.test(file));
            if (files.length === 0) this.error(`No licence file in ${name}`);
            const text = files.map((file) => readFileSync(path.join(at, file), 'utf8').trim()).join('\n\n');
            notices.set(`${name} ${version}`, `${name} ${version} (${license})\n\n${text}`);
          }
          visit(at);
        }
      };
      visit(appDir);
      const sorted = [...notices.keys()].sort().map((key) => notices.get(key));
      this.emitFile({
        type: 'asset',
        fileName: 'third-party-licenses.txt',
        source: `Third-party software and fonts used by this page.\n\n${sorted.join(`\n\n${'-'.repeat(72)}\n\n`)}\n`,
      });
    },
  };
}

// ui-lab.html and art-lab.html are dev-server pages only: the build input is index.html alone.
export default defineConfig({
  plugins: [react(), thirdPartyLicenses()],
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
