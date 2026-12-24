import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const BUNDLE_ID = 'virtual:content-bundle';

/** The content bundle (written by `npm run content:build`) as a module, so that tsc never reads the big JSON. */
function contentBundle(): Plugin {
  return {
    name: 'quantillion:content-bundle',
    resolveId: (id) => (id === BUNDLE_ID ? `\0${BUNDLE_ID}` : undefined),
    load(id) {
      if (id !== `\0${BUNDLE_ID}`) return;
      const json = readFileSync(here('../../packages/content/dist/bundle.json'), 'utf8');
      return `export default JSON.parse(${JSON.stringify(json)});`;
    },
  };
}

function outputName(): Plugin {
  return {
    name: 'quantillion:output-name',
    closeBundle: () => {
      renameSync(here('dist/index.html'), here('dist/quantillion.html'));
      // The licences of the inlined packages and fonts travel with the file, as a comment at its end.
      const licences = here('../web/dist/third-party-licenses.txt');
      if (!existsSync(licences)) {
        console.warn('No third-party licences in the file: run `npm run build` first.');
        return;
      }
      const text = readFileSync(licences, 'utf8').replaceAll('-->', '--').replaceAll('--!>', '--');
      const page = readFileSync(here('dist/quantillion.html'), 'utf8');
      writeFileSync(here('dist/quantillion.html'), `${page.trimEnd()}\n<!--\n${text}-->\n`);
    },
  };
}

export default defineConfig({
  root: here('.'),
  plugins: [react(), contentBundle(), viteSingleFile(), outputName()],
  ...(process.env.VITE_CACHE_DIR ? { cacheDir: process.env.VITE_CACHE_DIR } : {}),
  css: {
    postcss: {
      plugins: [
        {
          // Every browser we support reads woff2: the woff copies would only make the file bigger.
          postcssPlugin: 'woff2-only',
          Declaration: {
            src: (decl) => {
              const value = decl.value.replace(/,\s*url\([^)]*\.woff\)\s*format\(["']woff["']\)/g, '');
              if (value !== decl.value) decl.value = value;
            },
          },
        },
      ],
    },
  },
  build: {
    target: 'es2022',
    sourcemap: false,
    modulePreload: false,
    emptyOutDir: true,
  },
});
