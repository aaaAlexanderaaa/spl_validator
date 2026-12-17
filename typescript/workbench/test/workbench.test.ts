// Role: Unit tests for @spl-validator/workbench deterministic SVG folding, diagnostic badges, and slim vs full bundles.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { renderSplDiagramSvg } from "../src/diagramSvg.js";
import { buildDisplayStages } from "../src/stageFolding.js";
import { buildTopologyGraph } from "../src/topologyModel.js";
import { renderVerticalTopologySvg } from "../src/topologySvgExport.js";
import {
  buildDisplayFilterTree,
  buildUnifiedFilterOverview,
  evaluateFilterTree,
  formatDisplayFormula,
  hasMixedPrecedence,
} from "../src/filterTreeLogic.js";
import { buildJsonSchemaTree, formatJsonSchemaPreview } from "../src/jsonSchemaPreview.js";
import { renderTopologyRowHtml } from "../src/topologyHtml.js";
import { parseMacrosConf, validate } from "@spl-validator/core";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const distDir = path.resolve(__dirname, "..", "dist");

describe("@spl-validator/workbench SVG diagram & bundles", () => {
  it("renders deterministic Chinese SVG with stages, Bezier lineage edges, filter/diagnostic badges, and dropped-field markers", () => {
    const spl = [
      "`sysmon` EventCode=1",
      '| rex field=_raw "ms=(?<raw_ms>\\d+)"',
      "| eval duration_s = round(raw_ms / 1000, 2)",
      "| stats avg(duration_s) AS avg_sec count BY host",
      "| rename avg_sec AS p_avg_sec",
    ].join("\n");
    const macros = parseMacrosConf("[sysmon]\ndefinition = index=windows sourcetype=sysmon\n");
    const rendered = renderSplDiagramSvg(spl, { strict: true, context: { macros }, locale: "zh-CN" });

    assert.ok(rendered.svg.startsWith("<svg "));
    assert.ok(rendered.width > 600);
    assert.ok(rendered.height > 150);
    assert.ok(rendered.svg.includes('data-field="p_avg_sec"'));
    assert.ok(rendered.svg.includes('data-field="duration_s"'));
    assert.ok(rendered.svg.includes("spl-edge"));
    assert.ok(rendered.svg.includes("丢弃"));
    assert.deepEqual(rendered.lineage!.outputOrigins["p_avg_sec"]!.rootFields, ["_raw"]);
  });

  it("folds consecutive eval stages by default and supports Compact Logical View across independent where filters", () => {
    const spl = [
      "index=sec sourcetype=app",
      "| eval a = x + 1",
      "| eval b = a * 2",
      "| where status >= 400",
      "| eval c = y + 3",
      "| stats count BY host",
    ].join("\n");
    const res = validate(spl);
    assert.ok(res.lineage);

    const folded = buildDisplayStages(res.lineage, { foldAdjacent: true, compactLogicalView: false });
    assert.equal(folded.stages.length, 5, "adjacent eval a+b fold into 1 card, keeping where & eval c separate");
    assert.equal(folded.stages[1]!.command, "eval ×2");

    const compact = buildDisplayStages(res.lineage, { foldAdjacent: true, compactLogicalView: true });
    assert.equal(compact.stages.length, 4, "independent eval c merges with eval a+b across independent where filter");
    assert.equal(compact.stages[1]!.command, "eval ×3");
    assert.equal(compact.stages[1]!.isCompactCrossFilter, true);

    const svgHighlighted = renderSplDiagramSvg(spl, { highlightedStageIndex: 3 });
    assert.ok(svgHighlighted.svg.includes("is-highlighted"));
  });

  it("renders clickable where filter badges and inline condition chips even when the where stage also carries warnings", () => {
    const spl = [
      "index=web sourcetype=access_combined status!=200",
      "| eval duration_s = round(duration_ms / 1000, 2)",
      "| where duration_s >= 2 OR status >= 500",
      "| stats count BY host",
    ].join("\n");
    const rendered = renderSplDiagramSvg(spl, { strict: true, locale: "zh-CN" });
    assert.ok(
      rendered.svg.includes('class="spl-stage-filter"') && rendered.svg.includes('data-filter-stage="2"'),
      "where stage (index 2) must keep a clickable spl-stage-filter badge even when SEM-WHE warning is present",
    );
    assert.ok(rendered.svg.includes('class="spl-stage-diag"') && rendered.svg.includes('data-stage="2"'));
    assert.ok(rendered.svg.includes("过滤 2"), "where stage must display its parsed filter condition count");
    assert.ok(rendered.svg.includes("duration_s &gt;= 2") || rendered.svg.includes("status &gt;= 500"), "where stage card body should preview filter conditions");
  });

  it("emits slim autoloader alongside full Reference bundle, CSS, standalone HTML app, and embed demo", () => {
    const expected = [
      "index.mjs",
      "index.d.ts",
      "spl-workbench.global.js",
      "spl-workbench.autoloader.js",
      "spl-workbench-full.global.js",
      "spl-workbench.css",
      path.join("app", "index.html"),
      path.join("app", "embed-demo.html"),
    ];
    for (const rel of expected) {
      const full = path.join(distDir, rel);
      assert.ok(fs.existsSync(full), `Missing build artifact: ${rel}`);
      assert.ok(fs.statSync(full).size > 200, `Artifact too small: ${rel}`);
    }
    const slimSize = fs.statSync(path.join(distDir, "spl-workbench.autoloader.js")).size;
    const fullSize = fs.statSync(path.join(distDir, "spl-workbench-full.global.js")).size;
    assert.ok(fullSize > slimSize + 50_000, "full bundle should contain Reference encyclopedia while slim autoloader excludes it");
  });

  it("builds deterministic AST spatial topology with parallel eval DAG fan-out, nested boolean gates, and vertical SVG export", () => {
    const spl = [
      "`demo_inference`",
      '| rename "identity.arn" AS user_arn',
      '| eval s_a = if(match(prompt_text, "alpha"), 1, 0)',
      '| eval s_b = if(match(prompt_text, "beta"), 1, 0)',
      "| eval total = s_a + s_b",
      "| where s_a == 1 OR total >= 2",
      "| stats count BY user_arn",
      "| where prompt_text == \"x\"",
    ].join("\n");
    const macros = parseMacrosConf("[demo_inference]\ndefinition = index=demo_model sourcetype=demo:model\n");
    const res = validate(spl, { strict: true, context: { macros } });
    const graph = buildTopologyGraph(res, { locale: "zh-CN", foldAdjacent: true });

    // Eval DAG layer 0 has s_a & s_b in parallel; layer 1 has dependent convergence `total`
    const evalRow = graph.rows.find((r) => r.kind === "eval_dag");
    assert.ok(evalRow && evalRow.evalLayers?.length === 2, "expected 2-layer eval DAG (parallel fan-out -> convergence)");
    assert.deepEqual(evalRow.evalLayers![0]!.map((b) => b.targetField), ["s_a", "s_b"]);
    assert.deepEqual(evalRow.evalLayers![1]!.map((b) => b.targetField), ["total"]);

    // Filter gate preserves real OR branches
    const whereRow = graph.rows.find((r) => r.kind === "filter_gate" && r.primaryStageIndex === 5);
    assert.ok(whereRow && whereRow.gateGroups?.[0]?.op === "or");
    assert.equal(whereRow.gateGroups![0]!.items.length, 2);

    // Bidirectional lineage index traces total -> [s_a, s_b, prompt_text]
    const trace = graph.lineageIndex.traceField("total");
    assert.ok(trace.upstreamFields.includes("s_a") && trace.upstreamFields.includes("prompt_text"));

    // Vertical SVG export renders readable >= 11.5px typography with zero horizontal micro-shrink
    const vSvg = renderVerticalTopologySvg(res, { locale: "zh-CN", foldAdjacent: true });
    assert.ok(vSvg.svg.startsWith("<svg "));
    assert.ok(vSvg.svg.includes("+ s_a") && vSvg.svg.includes("+ total"));
    assert.ok(vSvg.height > 300);
  });

  it("computes exact De Morgan Keep/Drop duality, explicit parenthesized formulas, and 3-valued Kleene truth evaluation", () => {
    const res = validate(
      'index=fw action=blocked src_zone=dmz OR src_zone=untrust NOT dest_port=443 | where action == "blocked" AND bytes_out > 10000 OR severity == "critical" AND NOT cidrmatch("10.0.0.0/8", dest_ip)',
    );
    assert.equal(res.filterStages?.length, 2);

    // Stage 0 (search): OR binds tighter than AND -> AND(index, action, OR(dmz, untrust), NOT(dest_port=443))
    const s0 = res.filterStages![0]!;
    assert.equal(hasMixedPrecedence(s0.root), true);
    const keep0 = buildDisplayFilterTree(s0.root, s0.mode, "keep", "zh-CN");
    const drop0 = buildDisplayFilterTree(s0.root, s0.mode, "drop", "zh-CN");
    assert.equal(keep0.kind, "and");
    assert.equal(drop0.kind, "or", "De Morgan flips top-level AND into OR");
    assert.match(formatDisplayFormula(keep0), /\(src_zone = dmz OR src_zone = untrust\)/);
    assert.match(formatDisplayFormula(keep0), /NOT dest_port = 443/, "Keep mode keeps explicit NOT without double-negation");
    assert.match(formatDisplayFormula(drop0), /dest_port = 443/, "double negation cancels NOT(dest_port=443) cleanly in Drop mode");

    // Stage 1 (where): AND binds tighter than OR -> OR(AND(a, b), AND(c, NOT d))
    const s1 = res.filterStages![1]!;
    assert.equal(hasMixedPrecedence(s1.root), true);
    const keep1 = buildDisplayFilterTree(s1.root, s1.mode, "keep", "zh-CN");
    const drop1 = buildDisplayFilterTree(s1.root, s1.mode, "drop", "zh-CN");
    assert.equal(keep1.kind, "or");
    assert.equal(drop1.kind, "and", "De Morgan flips top-level OR into AND");

    // Short-circuit 3-valued evaluation: making first AND branch both true -> root immediately true!
    const branch1Leaves = keep1.children![0]!.children!;
    const states = new Map<string, true | false | null>([
      [branch1Leaves[0]!.sourceId, true],
      [branch1Leaves[1]!.sourceId, true],
    ]);
    assert.equal(evaluateFilterTree(keep1, states, "keep").rootValue, true);
    assert.equal(evaluateFilterTree(drop1, states, "drop").rootValue, false);
  });

  it("builds unified all-stage filter overview, preserves compound NOT (A AND B) in Keep mode, and layouts large flat eval cleanly", () => {
    const spl = [
      'index=sensor_logs name="http_events" sourcetype="sensor:results"',
      '  (net.http.url IN ("*a*", "*b*", "*c*", "*d*", "*e*", "*f*", "*g*", "*h*", "*i*"))',
      "  ``` internal traffic ```",
      "  AND (net.orig_h=172.16.0.0/12 OR net.resp_h=172.16.0.0/12)",
      "  ``` skip proxy ```",
      '  AND NOT (host = "edge*" AND net.path = "*/proxy*")',
      "``` drop forwarded ```",
      `| where !(match('net.http.host', "^\\d+\\.\\d+\\.\\d+\\.\\d+$") and 'net.http.host'!='net.resp_h')`,
      '| eval f1="a", f2=_time, f3=_time, f4="b", f5="c", f6="d", body=json_object("ts", \'net.ts\', "url", \'net.http.url\'), ext=json_object()`post_alert(prod)`',
    ].join("\n");
    const res = validate(spl);
    assert.ok(res.filterStages?.length === 2);

    // Unified overview aggregates Scope (3), Must Match (2), and Exclusions across BOTH stages (2)
    const overview = buildUnifiedFilterOverview(res.filterStages!, "zh-CN");
    assert.equal(overview.scope.length, 3);
    assert.equal(overview.matches.length, 2);
    assert.equal(overview.exclusions.length, 2);
    assert.equal(overview.exclusions[0]!.comment, "skip proxy");
    assert.equal(overview.exclusions[0]!.node.kind, "not", "compound NOT (A AND B) stays intact in Keep mode");
    assert.equal(overview.exclusions[1]!.command, "where");
    assert.equal(overview.exclusions[1]!.comment, "drop forwarded");
    assert.equal(overview.exclusions[1]!.node.kind, "not");

    // 3-valued truth evaluator handles compound kind="not" cleanly (both inner conditions true -> excluded -> false)
    const whereKeep = buildDisplayFilterTree(res.filterStages![1]!.root, "where", "keep", "zh-CN");
    assert.equal(whereKeep.kind, "not");
    assert.match(formatDisplayFormula(whereKeep), /^NOT \(match\('net\.http\.host'/);
    const innerLeaves = whereKeep.children![0]!.children!;
    const bothTrue = new Map<string, true | false | null>([
      [innerLeaves[0]!.sourceId, true],
      [innerLeaves[1]!.sourceId, true],
    ]);
    assert.equal(evaluateFilterTree(whereKeep, bothTrue, "keep").rootValue, false);

    // Topology renders compound where exclusion as not_and (with full match() text) and 8-field flat eval as transform with json_object summary & macro badge
    const graph = buildTopologyGraph(res, { locale: "zh-CN", foldAdjacent: true });
    const whereRow = graph.rows.find((r) => r.kind === "filter_gate");
    assert.equal(whereRow?.gateGroups?.[0]?.op, "not_and");
    assert.match(whereRow!.gateGroups![0]!.items[0]!.text, /match\('net\.http\.host'/);

    const evalRow = graph.rows.find((r) => r.canonicalCommand === "eval");
    assert.equal(evalRow?.kind, "transform", "large flat 1-layer eval renders as compact transform grid instead of wide fan-out");
    assert.equal(evalRow?.macro?.macroName, "post_alert");
    const bodyMap = evalRow?.mappings.find((m) => m.output.field === "body");
    assert.equal(bodyMap?.exprShort, "json_object(2 组键值)");

    // Lineage ribbon on multi-assignment eval names the exact derived target (`body`), not the first unrelated field (`f1`)
    const urlTrace = graph.lineageIndex.traceField("net.http.url");
    const evalEv = urlTrace.events.find((e) => e.stageIndex === 2);
    assert.equal(evalEv?.labelZh, "派生 body");
  });

  it("formats pseudo-JSON previews, builds output schema trees, and attaches expanded hover previews to topology eval nodes", () => {
    const spl = [
      "index=sec",
      '| eval actor = json_object("user", User, "ip", \'event.src_ip\')',
      '| eval payload = if(sev=="high", json_object("actor", actor, "severity", "high", "tags", mv_to_json_array(tag_list)), json_object("actor", actor, "severity", "low", "note", reason))',
      "| table payload",
    ].join("\n");
    const res = validate(spl);
    const tree = buildJsonSchemaTree(res);
    assert.equal(tree.entries.length, 1);

    const entry = tree.entries[0]!;
    assert.equal(entry.field, "payload");
    assert.ok(entry.preview.includes('"user": <User>'));
    assert.ok(entry.preview.includes('"ip": <event.src_ip>'));
    assert.ok(entry.preview.includes('"severity": "high" | "low"'));
    assert.ok(entry.preview.includes('"tags"?: ['));
    assert.ok(entry.preview.includes('"note"?: <reason>'));
    assert.ok(entry.compactPreview.includes('"user": <User>'));

    const truncated = formatJsonSchemaPreview(entry.schema, { maxLines: 3 });
    assert.match(truncated, /\/\/ \.\.\. \(\+\d+ lines\)$/);

    const graph = buildTopologyGraph(res, { locale: "zh-CN", foldAdjacent: true });
    const evalRow = graph.rows.find((r) => r.kind === "eval_dag");
    assert.ok(evalRow?.evalLayers?.length === 2);
    const actorBranch = evalRow.evalLayers![0]!.find((b) => b.targetField === "actor");
    const payloadBranch = evalRow.evalLayers![1]!.find((b) => b.targetField === "payload");
    assert.equal(actorBranch?.exprShort, "json_object(2 组键值)");
    assert.ok(actorBranch?.jsonPreview?.includes('"ip": <event.src_ip>'));
    assert.ok(payloadBranch?.jsonPreview?.includes('"actor": {'));
    assert.ok(payloadBranch?.jsonPreview?.includes('"note"?: <reason>'));

    const html = renderTopologyRowHtml(evalRow, 1, graph.rows.length, true, null);
    assert.ok(html.includes("&lt;event.src_ip&gt;"), "topology eval hover title should contain expanded pseudo-JSON preview");
  });
});
