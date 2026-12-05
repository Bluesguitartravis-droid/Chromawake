// Bundles src/main.ts (+ three.js, GLTFLoader) into dist/bundle.js. Fully offline output. dist/ is regenerable.
import { build } from 'esbuild';
const watch = process.argv.includes('--watch');
const opts = { entryPoints: ['src/main.ts'], bundle: true, format: 'esm', target: 'es2022', outfile: 'dist/bundle.js', minify: !watch, sourcemap: false, legalComments: 'none', logLevel: 'info' };
if (watch) { const { context } = await import('esbuild'); const c = await context(opts); await c.watch(); } else await build(opts);
