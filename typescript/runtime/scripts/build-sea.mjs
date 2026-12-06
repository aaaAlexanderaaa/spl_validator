#!/usr/bin/env node
// Role: Package @spl-validator/runtime's single-file spl-validator.cjs into a standalone native binary via Node.js >= 22 SEA.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const runtimeRoot = path.resolve(__dirname, '..');
const cjsBundle = path.join(runtimeRoot, 'dist', 'spl-validator.cjs');
const seaDir = path.join(runtimeRoot, 'dist', 'sea');
const seaConfigPath = path.join(seaDir, 'sea-config.json');
const seaBlobPath = path.join(seaDir, 'sea-prep.blob');
const binName = process.platform === 'win32' ? 'spl-validator.exe' : 'spl-validator';
const outBinary = path.join(seaDir, binName);

if (!fs.existsSync(cjsBundle)) {
  console.error(`Missing CJS bundle: ${cjsBundle}. Run 'npm run build -w runtime' first.`);
  process.exit(2);
}

fs.mkdirSync(seaDir, { recursive: true });

// 1. Write Node 22 SEA config (disable experimental warning so JSON/NDJSON stdout stays clean)
const seaConfig = {
  main: cjsBundle,
  output: seaBlobPath,
  disableExperimentalSEAWarning: true,
  useCodeCache: false,
};
fs.writeFileSync(seaConfigPath, JSON.stringify(seaConfig, null, 2) + '\n');

// 2. Generate SEA preparation blob
execFileSync(process.execPath, ['--experimental-sea-config', seaConfigPath], { stdio: 'inherit' });

// 3. Copy Node binary
fs.copyFileSync(process.execPath, outBinary);
if (process.platform !== 'win32') {
  fs.chmodSync(outBinary, 0o755);
}

// 4. Remove existing signature on macOS before injecting SEA blob
if (process.platform === 'darwin') {
  execFileSync('codesign', ['--remove-signature', outBinary], { stdio: 'inherit' });
}

// 5. Inject SEA blob using postject
const postjectArgs = [
  '--yes',
  'postject',
  outBinary,
  'NODE_SEA_BLOB',
  seaBlobPath,
  '--sentinel-fuse',
  'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2',
];
if (process.platform === 'darwin') {
  postjectArgs.push('--macho-segment-name', 'NODE_SEA');
}
execFileSync('npx', postjectArgs, { stdio: 'inherit' });

// 6. Re-sign ad-hoc on macOS so Gatekeeper/local execution allows running immediately
if (process.platform === 'darwin') {
  execFileSync('codesign', ['--sign', '-', outBinary], { stdio: 'inherit' });
}

const sizeMb = (fs.statSync(outBinary).size / (1024 * 1024)).toFixed(1);
console.log(`Built standalone Node SEA binary -> ${outBinary} (${sizeMb} MB, ${process.platform}-${process.arch})`);
