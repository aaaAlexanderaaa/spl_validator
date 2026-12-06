#!/usr/bin/env node
// Role: Extract a single command or INI stanza from data/official_conf/ without loading full files into context.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..', '..');
const defaultConfDir = path.join(repoRoot, 'data', 'official_conf');

const args = process.argv.slice(2);
function getArg(flag, fallback = undefined) {
  const idx = args.indexOf(flag);
  if (idx !== -1 && idx + 1 < args.length) return args[idx + 1];
  const eq = args.find((a) => a.startsWith(`${flag}=`));
  if (eq) return eq.slice(flag.length + 1);
  return fallback;
}

const command = getArg('--command');
const file = getArg('--file', 'searchbnf.conf');
const stanza = getArg('--stanza');
const confDir = path.resolve(getArg('--conf-dir', defaultConfDir));

if (!command && !stanza) {
  console.error('Usage: extract-stanza.mjs --command <name> | --file <conf> --stanza <name>');
  process.exit(2);
}

const targetFile = path.join(confDir, command ? 'searchbnf.conf' : file);
if (!fs.existsSync(targetFile)) {
  console.error(`Config file not found: ${targetFile}`);
  process.exit(2);
}

const targetStanza = command
  ? (command.endsWith('-command') ? command : `${command}-command`)
  : stanza;
const header = `[${targetStanza}]`;
const wantedKeys = ['syntax', 'simplesyntax', 'alias', 'shortdesc', 'usage', 'external category', 'tags'];

const lines = fs.readFileSync(targetFile, 'utf8').split(/\r?\n/);
const out = [];
let inBlock = false;
for (const line of lines) {
  const trimmed = line.trim();
  if (!inBlock) {
    if (trimmed === header) {
      inBlock = true;
      out.push(line);
    }
    continue;
  }
  if (/^\[[^\]]+\]$/.test(trimmed) && trimmed !== header) {
    break;
  }
  if (command) {
    if (!trimmed || trimmed.startsWith('#')) continue;
    const lower = trimmed.toLowerCase();
    if (wantedKeys.some((k) => lower.startsWith(k))) {
      out.push(line);
    }
  } else {
    out.push(line);
  }
}

if (out.length === 0) {
  console.error(`Stanza not found: ${header}`);
  process.exit(1);
}
console.log(out.join('\n'));
