#!/usr/bin/env node
// Role: Build slim ESM/IIFE/autoloader bundles, full SPL Studio bundle (with 10.0 Reference & demos), CSS, frameless HTML app, and embed demo.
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

// 1. Slim ESM library bundle
await esbuild.build({
  ...shared,
  entryPoints: [path.join(root, 'src', 'index.ts')],
  format: 'esm',
  outfile: path.join(dist, 'index.mjs'),
});

// 2. Slim Global IIFE bundle (window.SplWorkbenchLib)
await esbuild.build({
  ...shared,
  entryPoints: [path.join(root, 'src', 'index.ts')],
  format: 'iife',
  globalName: 'SplWorkbenchLib',
  minify: true,
  outfile: path.join(dist, 'spl-workbench.global.js'),
});

// 3. Slim Markmap-style zero-config autoloader bundle (excludes 170KB Reference encyclopedia)
await esbuild.build({
  ...shared,
  entryPoints: [path.join(root, 'src', 'autoloader.ts')],
  format: 'iife',
  minify: true,
  outfile: path.join(dist, 'spl-workbench.autoloader.js'),
});

// 4. Full SPL Studio bundle (includes CodeMirror 6 + 10.0 Reference Lookup + 10 curated demos)
await esbuild.build({
  ...shared,
  entryPoints: [path.join(root, 'src', 'full.ts')],
  format: 'iife',
  minify: true,
  outfile: path.join(dist, 'spl-workbench-full.global.js'),
});

// 5. Emit combined standalone CSS
const styles1 = /export const WORKBENCH_CSS = `([\s\S]*)`;/.exec(fs.readFileSync(path.join(root, 'src', 'styles.ts'), 'utf8'))?.[1] ?? '';
const styles2 = /export const WORKBENCH_EXTRA_CSS = `([\s\S]*)`;/.exec(fs.readFileSync(path.join(root, 'src', 'stylesExtra.ts'), 'utf8'))?.[1] ?? '';
const styles3 = /export const WORKBENCH_TOPOLOGY_CSS = `([\s\S]*)`;/.exec(fs.readFileSync(path.join(root, 'src', 'stylesTopology.ts'), 'utf8'))?.[1] ?? '';
const styles4 = /export const WORKBENCH_REF_CSS = `([\s\S]*)`;/.exec(fs.readFileSync(path.join(root, 'src', 'stylesRef.ts'), 'utf8'))?.[1] ?? '';
fs.writeFileSync(path.join(dist, 'spl-workbench.css'), `${styles1.trim()}\n${styles2.trim()}\n${styles3.trim()}\n${styles4.trim()}\n`);

// 6. Build calm full-viewport daylight SPL Studio HTML (zero duplicated outer header, zero preset wall)
const fullBundleCode = fs.readFileSync(path.join(dist, 'spl-workbench-full.global.js'), 'utf8');

const standaloneHtml = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>SPL Studio — Splunk Enterprise 10.4.4 经典 SPL 离线静态分析与可视化编辑器</title>
  <style>
    html, body {
      margin: 0;
      padding: 0;
      height: 100%;
      background: linear-gradient(180deg, #eef2f7 0%, #f5f7fa 100%);
      color: #0f172a;
      font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang SC", Inter, system-ui, sans-serif;
    }
    main {
      height: 100dvh;
      padding: 14px;
      box-sizing: border-box;
      display: flex;
      flex-direction: column;
    }
    #workbench-root {
      flex: 1;
      min-height: 0;
      display: flex;
      flex-direction: column;
    }
  </style>
</head>
<body>
  <main>
    <div id="workbench-root"></div>
  </main>
  <script>${fullBundleCode}</script>
  <script>
    const firstDemo = window.SPL_REFERENCE_DATA.demos[0];
    window.SplWorkbench.create('#workbench-root', {
      spl: firstDemo.spl,
      rawMacrosConf: firstDemo.macrosConf,
      context: { indexCatalog: firstDemo.indexCatalog },
      mode: 'workbench',
      locale: 'zh-CN',
      strict: true,
      studioHeight: '100%',
      title: 'SPL Studio'
    });
  </script>
</body>
</html>
`;
fs.writeFileSync(path.join(appDir, 'index.html'), standaloneHtml);

// 7. Build Chinese-first Markmap-style Website Embed Demo
const embedDemoHtml = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>SPL Studio — 网站直嵌演示（Markmap 风格）</title>
  <style>
    body { margin: 0; background: #fafaf9; color: #1c1917; font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang SC", system-ui, sans-serif; line-height: 1.65; }
    article { max-width: 980px; margin: 0 auto; padding: 36px 24px 64px; }
    h1 { font-size: 24px; letter-spacing: -0.02em; margin-bottom: 8px; }
    h2 { font-size: 16px; margin-top: 32px; margin-bottom: 10px; }
    p { color: #44403c; font-size: 14px; }
    code { font-family: ui-monospace, SF Mono, monospace; background: #f1f5f9; padding: 1px 5px; border-radius: 4px; font-size: 13px; }
  </style>
</head>
<body>
  <article>
    <h1>在技术文档与内部平台中直接嵌入 SPL 可视化组件</h1>
    <p>只需引入 <code>spl-workbench.autoloader.js</code>，即可自动把 <code>&lt;div data-spl-workbench&gt;</code> 或 <code>&lt;spl-workbench&gt;</code> 升级为带 Shadow DOM 样式隔离的交互式管道血缘、原地过滤树与节点诊断组件。</p>

    <h2>1. 声明式 <code>data-spl-workbench</code>（连续 eval 自动折叠 + 点击过滤节点原地看过滤树）</h2>
    <div data-spl-workbench data-mode="visualizer" data-height="320" data-title="安全检测管道：连续 eval 折叠与 where 过滤树">
index=demo_model sourcetype=demo:model:invocation
| rename "identity.arn" AS user_arn
| eval s_override = if(match(prompt_text, "(?i)ignore"), 1, 0)
| eval s_jailbreak = if(match(prompt_text, "(?i)jailbreak"), 1, 0)
| eval signal_count = s_override + s_jailbreak
| where s_override == 1 OR signal_count >= 2
| stats count BY user_arn modelId
    </div>

    <h2>2. 原生 Web Component <code>&lt;spl-workbench&gt;</code>（节点角标高亮上游字段丢失）</h2>
    <spl-workbench mode="visualizer" height="290" title="常见排错：stats 后引用被丢弃字段">
index=auth action=failure status!=200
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

const autoKb = (fs.statSync(path.join(dist, 'spl-workbench.autoloader.js')).size / 1024).toFixed(1);
const fullKb = (fs.statSync(path.join(dist, 'spl-workbench-full.global.js')).size / 1024).toFixed(1);
console.log(`Built @spl-validator/workbench (autoloader=${autoKb} KB, full=${fullKb} KB) -> ${dist}`);
