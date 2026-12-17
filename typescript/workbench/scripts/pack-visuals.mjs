#!/usr/bin/env node
// Role: Build and npm-pack a zero-DOM, zero-CodeMirror @spl-validator/visuals tarball for host integration.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as esbuild from "esbuild";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");
const outDirArg = process.argv[2];
const outDir = outDirArg ? path.resolve(outDirArg) : path.join(root, "dist");
const version = JSON.parse(fs.readFileSync(path.join(root, "..", "core", "package.json"), "utf8")).version;

const stageDir = fs.mkdtempSync(path.join(os.tmpdir(), "spl-validator-visuals-"));
const distDir = path.join(stageDir, "dist");
fs.mkdirSync(distDir, { recursive: true });

try {
  await esbuild.build({
    entryPoints: [path.join(root, "src", "visuals.ts")],
    bundle: true,
    format: "esm",
    platform: "neutral",
    target: ["es2022"],
    external: ["@spl-validator/core"],
    legalComments: "none",
    outfile: path.join(distDir, "index.mjs"),
  });

  // Copy the emitted .d.ts files for visuals and its pure internal modules
  const dtsFiles = [
    "visuals.d.ts",
    "diagramSvg.d.ts",
    "stageFolding.d.ts",
    "topologyModel.d.ts",
    "topologyLineage.d.ts",
    "topologyTypes.d.ts",
    "topologySvgExport.d.ts",
    "filterTreeLogic.d.ts",
    "jsonSchemaPreview.d.ts",
  ];
  for (const file of dtsFiles) {
    const srcPath = path.join(root, "dist", file);
    if (!fs.existsSync(srcPath)) {
      throw new Error(`Missing TypeScript declaration file: ${srcPath}. Run tsc first.`);
    }
    fs.copyFileSync(srcPath, path.join(distDir, file));
  }

  // Re-export visuals.d.ts as dist/index.d.ts
  fs.writeFileSync(path.join(distDir, "index.d.ts"), 'export * from "./visuals.js";\n');

  const pkg = {
    name: "@spl-validator/visuals",
    version,
    description: "Zero-DOM, zero-editor SPL topology SVG and filter-tree logic for @spl-validator/core",
    type: "module",
    main: "./dist/index.mjs",
    module: "./dist/index.mjs",
    types: "./dist/index.d.ts",
    exports: {
      ".": {
        types: "./dist/index.d.ts",
        import: "./dist/index.mjs",
      },
    },
    files: ["dist"],
    peerDependencies: {
      "@spl-validator/core": `>=${version}`,
    },
  };
  fs.writeFileSync(path.join(stageDir, "package.json"), JSON.stringify(pkg, null, 2) + "\n");

  fs.mkdirSync(outDir, { recursive: true });
  const tgzName = execFileSync("npm", ["pack", "--pack-destination", outDir], {
    cwd: stageDir,
    encoding: "utf8",
  })
    .trim()
    .split(/\r?\n/)
    .pop();
  console.log(`Packed @spl-validator/visuals -> ${path.join(outDir, tgzName)}`);
} finally {
  fs.rmSync(stageDir, { recursive: true, force: true });
}
