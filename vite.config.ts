import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { build, type Plugin } from 'vite';
import { defineConfig } from 'vitest/config';
import { crx } from '@crxjs/vite-plugin';
import manifest from './manifest.json' with { type: 'json' };

/**
 * Content scripts are built here as standalone IIFE files, not by CRXJS. CRXJS loads them with a
 * dynamic import(): that breaks in the page's MAIN world, runs after document_start (too late to hook
 * fingerprinting APIs), and makes the files web-accessible, which lets any site detect the extension.
 */
const { content_scripts: contentScripts, ...baseManifest } = manifest;
const OUT_DIR = 'dist';

function standaloneContentScripts(): Plugin {
  return {
    name: 'standalone-content-scripts',
    apply: 'build',
    async closeBundle() {
      const built = [];
      for (const cs of contentScripts) {
        const js: string[] = [];
        for (const entry of cs.js) {
          const name = entry.replace(/^.*\//, '').replace(/\.ts$/, '');
          await build({
            configFile: false,
            publicDir: false,
            logLevel: 'warn',
            build: {
              outDir: resolve(OUT_DIR, 'content'),
              emptyOutDir: false,
              target: 'chrome120',
              lib: { entry: resolve(entry), formats: ['iife'], name: `cookieWatch_${name.replace(/\W/g, '_')}`, fileName: () => `${name}.js` },
            },
          });
          js.push(`content/${name}.js`);
        }
        built.push({ ...cs, js });
      }
      const path = resolve(OUT_DIR, 'manifest.json');
      const out = JSON.parse(await readFile(path, 'utf8'));
      out.content_scripts = built;
      await writeFile(path, JSON.stringify(out, null, 2));
    },
  };
}

export default defineConfig({
  plugins: [crx({ manifest: baseManifest as typeof manifest }), standaloneContentScripts()],
  build: {
    outDir: OUT_DIR,
    target: 'chrome120',
    emptyOutDir: true,
    chunkSizeWarningLimit: 1000, // the bundled tracker data is ~770 kB
    modulePreload: { polyfill: false }, // Chrome supports modulepreload; keeps fetch() out of the bundles
    rollupOptions: {
      // Extension pages not referenced by the manifest.
      input: {
        dashboard: 'src/ui/dashboard/index.html',
        complaint: 'src/ui/complaint/index.html',
      },
    },
  },
  test: { include: ['test/**/*.test.ts'], environment: 'node' },
});
