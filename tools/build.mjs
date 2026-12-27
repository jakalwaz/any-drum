import { build } from 'esbuild';
import { copyFileSync } from 'node:fs';
const at = (p) => new URL(`../${p}`, import.meta.url);
await build({ entryPoints: { app: 'src/main.js', solver: 'src/worker.js' }, outdir: 'site', bundle: true, minify: true, format: 'iife', target: 'es2022', legalComments: 'none' });
for (const [f, axis] of [['anybody', 'standard'], ['schibsted-grotesk', 'wght']]) copyFileSync(at(`node_modules/@fontsource-variable/${f}/files/${f}-latin-${axis}-normal.woff2`), at(`site/fonts/${f}.woff2`));
