// Bundles the Worker into dist/worker.js (files in public/ are included as text).
// `wrangler deploy` does the same on its own; this is for deploying through the API.
import { build } from 'esbuild';
import { readFile } from 'node:fs/promises';

const publicAsText = {
  name: 'public-as-text',
  setup(b) {
    b.onLoad({ filter: /[\\/]public[\\/].*\.png$/ }, async (args) => ({ contents: await readFile(args.path), loader: 'binary' }));
    b.onLoad({ filter: /[\\/]public[\\/]/ }, async (args) => ({ contents: await readFile(args.path, 'utf8'), loader: 'text' }));
  },
};

await build({
  entryPoints: ['src/index.js'],
  bundle: true,
  format: 'esm',
  platform: 'browser',
  target: 'es2022',
  conditions: ['workerd', 'worker', 'browser'],
  mainFields: ['browser', 'module', 'main'],
  external: ['node:*', 'cloudflare:*'],
  outfile: 'dist/worker.js',
  plugins: [publicAsText],
  logLevel: 'info',
});
