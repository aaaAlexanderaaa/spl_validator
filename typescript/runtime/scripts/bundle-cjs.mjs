#!/usr/bin/env node
// Role: Bundle @spl-validator/runtime + @spl-validator/core into a single self-contained Node >= 22 CJS executable bundle.
import * as esbuild from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const runtimeRoot = path.resolve(__dirname, '..');
const outFile = path.join(runtimeRoot, 'dist', 'spl-validator.cjs');

await esbuild.build({
  entryPoints: [path.join(runtimeRoot, 'src', 'cli.ts')],
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'cjs',
  outfile: outFile,
  minify: false,
  sourcemap: false,
});

fs.chmodSync(outFile, 0o755);
const kb = (fs.statSync(outFile).size / 1024).toFixed(1);
console.log(`Bundled dual-mode CLI -> ${outFile} (${kb} KB)`);
