#!/usr/bin/env node
// Role: Build ESM, IIFE global, markmap-style autoloader, CSS, standalone static HTML workbench app, and website embed demo.
import * as esbuild from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const dist = path.join(root, 'dist');
const appDir = path.join(dist, 'app');
const coreEntry = path.join(root, '..', 'core', 'dist', 'index.js');

fs.mkdirSync(appDir, { recursive: true });

const shared = {
  bundle: true,
  platform: 'browser',
  target: ['es2022', 'chrome114'],
  legalComments: 'none',
  alias: { '@spl-validator/core': coreEntry },
};

// 1. ESM library bundle
await esbuild.build({
  ...shared,
  entryPoints: [path.join(root, 'src', 'index.ts')],
  format: 'esm',
  outfile: path.join(dist, 'index.mjs'),
});

// 2. Global IIFE bundle (window.SplWorkbenchLib)
await esbuild.build({
  ...shared,
  entryPoints: [path.join(root, 'src', 'index.ts')],
  format: 'iife',
  globalName: 'SplWorkbenchLib',
  minify: true,
  outfile: path.join(dist, 'spl-workbench.global.js'),
});

// 3. Markmap-style zero-config autoloader bundle
await esbuild.build({
  ...shared,
  entryPoints: [path.join(root, 'src', 'autoloader.ts')],
  format: 'iife',
  minify: true,
  outfile: path.join(dist, 'spl-workbench.autoloader.js'),
});

// 4. Emit standalone CSS for optional light-DOM integrations
const stylesSrc = fs.readFileSync(path.join(root, 'src', 'styles.ts'), 'utf8');
const cssMatch = /export const WORKBENCH_CSS = `([\s\S]*)`;/.exec(stylesSrc);
if (cssMatch) {
  fs.writeFileSync(path.join(dist, 'spl-workbench.css'), cssMatch[1].trim() + '\n');
}

// 5. Build self-contained static HTML Single-Query Deep Workbench (zero server needed)
const autoloaderCode = fs.readFileSync(path.join(dist, 'spl-workbench.autoloader.js'), 'utf8');

const SAMPLE_SPL = `\`sysmon\` EventCode=1
| rex field=_raw "ms=(?<raw_ms>\\d+)"
| eval duration_s = round(raw_ms / 1000, 2)
| eval sev = if(duration_s > 2, "high", "normal")
| lookup users user OUTPUT department AS owner_dept
| stats avg(duration_s) AS avg_sec count BY host, owner_dept
| rename avg_sec AS p_avg_sec`;

const SAMPLE_MACROS = `[sysmon]
definition = index=windows sourcetype="XmlWinEventLog:Microsoft-Windows-Sysmon/Operational"`;

const standaloneHtml = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>SPL Validator — Single-Query Deep Workbench</title>
  <style>
    html, body { margin: 0; padding: 0; background: #f2f5f9; color: #0f172a; font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", Inter, system-ui, sans-serif; }
    main { max-width: 1220px; margin: 0 auto; padding: 24px 20px 40px; }
    .page-head { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: 12px; margin-bottom: 16px; }
    .page-head h1 { margin: 0; font-size: 20px; font-weight: 650; letter-spacing: -0.02em; }
    .page-head p { margin: 0; font-size: 13px; color: #475569; }
    .presets { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 14px; }
    .preset-btn { appearance: none; border: 1px solid #cbd5e1; background: #ffffff; color: #334155; font: inherit; font-size: 12px; font-weight: 500; padding: 5px 12px; border-radius: 999px; cursor: pointer; }
    .preset-btn:hover { border-color: #0071e3; color: #0071e3; }
    .preset-btn:focus-visible { outline: 2px solid #0071e3; outline-offset: 2px; }
  </style>
</head>
<body>
  <main>
    <div class="page-head">
      <h1>SPL Validator Workbench</h1>
      <p>Offline Splunk Enterprise 10.0 analyzer · real macro expansion · interactive field lineage · AutoFix diff</p>
    </div>
    <div class="presets" aria-label="Sample queries">
      <button type="button" class="preset-btn" data-preset="full">Macro + Rex + Lookup + Lineage</button>
      <button type="button" class="preset-btn" data-preset="dropped">Dropped Field Bug (LIN001)</button>
      <button type="button" class="preset-btn" data-preset="autofix">AutoFix Rewrite Demo</button>
    </div>
    <div id="workbench-root"></div>
  </main>
  <script>${autoloaderCode}</script>
  <script>
    const SAMPLES = {
      full: ${JSON.stringify(SAMPLE_SPL)},
      dropped: 'index=web sourcetype=access_combined\\n| eval latency_ms = bytes / 10\\n| stats count avg(bytes) AS avg_bytes BY host\\n| where latency_ms > 500',
      autofix: 'index=web status=500 or status=502\\n| eval a = 1\\n| eval b = a + 2\\n| join host [ search index=auth | fields host ]\\n| table *'
    };
    const wb = window.SplWorkbench.create('#workbench-root', {
      spl: SAMPLES.full,
      rawMacrosConf: ${JSON.stringify(SAMPLE_MACROS)},
      mode: 'workbench',
      strict: true,
      canvasHeight: 330,
      title: 'Single-Query Deep Workbench'
    });
    document.querySelectorAll('[data-preset]').forEach((btn) => {
      btn.addEventListener('click', () => wb.setSpl(SAMPLES[btn.dataset.preset]));
    });
  </script>
</body>
</html>
`;
fs.writeFileSync(path.join(appDir, 'index.html'), standaloneHtml);

// 6. Build Markmap-style Website Embed Demo (proving direct drop-in use inside static docs sites)
const embedDemoHtml = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>SPL Workbench — Website Embed Demo (Markmap-Style)</title>
  <style>
    body { margin: 0; background: #fafaf9; color: #1c1917; font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", system-ui, sans-serif; line-height: 1.65; }
    article { max-width: 960px; margin: 0 auto; padding: 36px 24px 64px; }
    h1 { font-size: 26px; letter-spacing: -0.02em; margin-bottom: 8px; }
    h2 { font-size: 17px; margin-top: 32px; margin-bottom: 10px; }
    p { color: #44403c; font-size: 14.5px; }
    code { font-family: ui-monospace, SF Mono, monospace; background: #f1f5f9; padding: 1px 5px; border-radius: 4px; font-size: 13px; }
  </style>
</head>
<body>
  <article>
    <h1>Embedding SPL Lineage Diagrams in Documentation</h1>
    <p>Drop <code>spl-workbench.autoloader.js</code> into any static website (similar to <code>markmap-autoloader</code>) and declare either a <code>&lt;div data-spl-workbench&gt;</code> block or a <code>&lt;spl-workbench&gt;</code> custom element.</p>

    <h2>1. Declarative <code>data-spl-workbench</code> Visualizer</h2>
    <div data-spl-workbench data-mode="visualizer" data-height="300" data-title="Access Log Latency Pipeline">
index=web sourcetype=access_combined
| rex field=_raw "ms=(?&lt;raw_ms&gt;\\d+)"
| eval duration_s = round(raw_ms / 1000, 2)
| stats avg(duration_s) AS avg_s perc95(duration_s) AS p95_s BY service
| sort 10 -p95_s
    </div>

    <h2>2. Native <code>&lt;spl-workbench&gt;</code> Custom Element</h2>
    <spl-workbench mode="visualizer" height="270" title="Dropped Field Pitfall (stats vs eventstats)">
index=auth action=failure
| eval risk_score = count_hint * 2
| stats count BY user
| where risk_score &gt; 10
    </spl-workbench>
  </article>
  <script src="../spl-workbench.autoloader.js"></script>
</body>
</html>
`;
fs.writeFileSync(path.join(appDir, 'embed-demo.html'), embedDemoHtml);

console.log(`Built @spl-validator/workbench bundles + standalone app to ${dist}`);
