// Role: Unit tests for @spl-validator/workbench deterministic SVG generator and built bundle artifacts.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { renderSplDiagramSvg } from "../src/diagramSvg.js";
import { parseMacrosConf } from "@spl-validator/core";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const distDir = path.resolve(__dirname, "..", "dist");

describe("@spl-validator/workbench SVG diagram & bundles", () => {
  it("renders deterministic SVG with stages, Bezier lineage edges, and dropped-field badges", () => {
    const spl = [
      "`sysmon` EventCode=1",
      '| rex field=_raw "ms=(?<raw_ms>\\d+)"',
      "| eval duration_s = round(raw_ms / 1000, 2)",
      "| stats avg(duration_s) AS avg_sec count BY host",
      "| rename avg_sec AS p_avg_sec",
    ].join("\n");
    const macros = parseMacrosConf("[sysmon]\ndefinition = index=windows sourcetype=sysmon\n");
    const rendered = renderSplDiagramSvg(spl, { strict: true, context: { macros } });

    assert.ok(rendered.svg.startsWith("<svg "));
    assert.ok(rendered.width > 600);
    assert.ok(rendered.height > 150);
    assert.ok(rendered.svg.includes('data-field="p_avg_sec"'));
    assert.ok(rendered.svg.includes('data-field="duration_s"'));
    assert.ok(rendered.svg.includes("spl-edge"));
    assert.ok(rendered.svg.includes("drops "));
    assert.deepEqual(rendered.lineage!.outputOrigins["p_avg_sec"]!.rootFields, ["_raw"]);
  });

  it("emits ESM, global IIFE, markmap-style autoloader, CSS, standalone HTML app, and embed demo", () => {
    const expected = [
      "index.mjs",
      "index.d.ts",
      "spl-workbench.global.js",
      "spl-workbench.autoloader.js",
      "spl-workbench.css",
      path.join("app", "index.html"),
      path.join("app", "embed-demo.html"),
    ];
    for (const rel of expected) {
      const full = path.join(distDir, rel);
      assert.ok(fs.existsSync(full), `Missing build artifact: ${rel}`);
      assert.ok(fs.statSync(full).size > 200, `Artifact too small: ${rel}`);
    }
  });
});
