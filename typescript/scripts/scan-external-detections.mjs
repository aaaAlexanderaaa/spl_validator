#!/usr/bin/env node
// Role: Scan an external Splunk detection YAML repository (e.g. splunk/security_content/detections) using the TypeScript runtime batch engine.
import { runBatchScan, formatBatchMarkdown, formatBatchSarif } from '../runtime/dist/batch.js';
import { loadProjectContext } from '../runtime/dist/contextLoader.js';

const args = process.argv.slice(2);
function getArg(flag, fallback) {
  const idx = args.indexOf(flag);
  if (idx !== -1 && args[idx + 1]) return args[idx + 1];
  const eq = args.find((a) => a.startsWith(`${flag}=`));
  return eq ? eq.slice(flag.length + 1) : fallback;
}

const rootDir = getArg('--root', process.env.SECURITY_CONTENT_ROOT);
if (!rootDir) {
  console.error('Usage: scan-external-detections.mjs --root <detections-dir> [--macros <dir>] [--loose] [--format summary|json|markdown|sarif]');
  process.exit(2);
}

const strict = !args.includes('--loose');
const format = getArg('--format', 'summary');
const macrosPath = getArg('--macros', undefined);
const context = macrosPath ? loadProjectContext({ macrosPaths: [macrosPath] }) : undefined;

const report = runBatchScan({ rootDir, strict, context });
const rate = report.total_files ? ((report.valid_files / report.total_files) * 100).toFixed(2) : '100.00';

if (format === 'json') {
  console.log(JSON.stringify(report, null, 2));
} else if (format === 'markdown') {
  console.log(formatBatchMarkdown(report));
} else if (format === 'sarif') {
  console.log(JSON.stringify(formatBatchSarif(report), null, 2));
} else {
  console.log(
    `Scanned ${report.total_files} detections (strict=${strict}): ${report.valid_files} valid (${rate}%), ${report.invalid_files} invalid, ${report.total_errors} errors.`,
  );
}
