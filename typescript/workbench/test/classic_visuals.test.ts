// Role: Contract tests for canonical cards, exact spans and path/value identity in pure visuals.
import assert from "node:assert/strict";
import { test } from "node:test";
import { validate } from "@spl-validator/core";
import {
  buildDisplayFilterTree, buildJsonSchemaTree, buildStageDiagnosticMap, buildTopologyGraph,
  buildUnifiedFilterOverview, evaluateFilterTree, formatDisplayFormula, renderTopologySvg,
} from "../src/visuals.js";
import { renderDiagnosticsPanel } from "../src/diagnosticsView.js";

test("R2 F-116 eval previews are taken from each assignment, not the stage's last value", () => {
  const spl = 'index=x | eval j=json_object("a",1),j=json_object("b",2),j=3 | table j';
  const r = validate(spl);
  const graph = buildTopologyGraph(r);
  const row = graph.rows[1];
  const items = row.evalLayers!.flat();
  assert.deepEqual(items.map(v => v.assignmentIndex), [0, 1, 2]);
  assert.equal(new Set(items.map(v => v.valueId)).size, 3);
  assert.match(items[0].jsonPreview!, /"a"/);
  assert.doesNotMatch(items[0].jsonPreview!, /"b"/);
  assert.match(items[1].jsonPreview!, /"b"/);
  assert.equal(items[2].jsonSchema, undefined);
  assert.deepEqual(items.map(v => spl.slice(v.origStart, v.origEnd)),
    ['j=json_object("a",1)', 'j=json_object("b",2)', "j=3"]);
  const unfolded = buildTopologyGraph(r, { expandedGroupIds: new Set([row.foldGroupId!]) }).rows[1];
  assert.deepEqual(unfolded.mappings.map(m => m.valueId), items.map(v => v.valueId));
  assert.equal(buildJsonSchemaTree(r).entries.length, 0);
  assert.equal(buildJsonSchemaTree(r).assignmentSnapshots!.length, 3);
});

test("Display collisions retain independent JSON identities and original macro-aware coordinates", () => {
  const spl = '`prefix` | eval j=json_object("a.b",1,"a",json_object("b",2)) | table j';
  const r = validate(spl, { context: { macros: {
    prefix: { name: "prefix", args: [], definition: "index=demo\nsourcetype=demo" },
  } } });
  const tree = buildJsonSchemaTree(r);
  const keys = tree.entries[0].flattenedKeys;
  assert.deepEqual(keys.map(k => k.path), ["j.a.b", "j.a.b"]);
  assert.ok(keys.every(k => k.collision && tree.byPathId!.get(k.pathId) === k));
  assert.equal(tree.byPathId!.size, 2);
  assert.deepEqual(keys.map(k => k.segments.length), [1, 2]);
  const graph = buildTopologyGraph(r);
  assert.equal(graph.rows[0].origEnd, "`prefix`".length);
  const row = graph.rows[1];
  assert.equal(row.origLine, 1);
  assert.equal(row.origStart, spl.indexOf("eval"));
  assert.equal(row.origEnd, spl.indexOf(" | table"));
  assert.equal(row.mappings[0].origStart, spl.indexOf("j=json"));
  assert.equal(row.mappings[0].origEnd, row.origEnd);
  assert.ok(tree.entries[0].expandedStart!.offset > tree.entries[0].start!.offset);
  assert.ok(renderTopologySvg(r).svg.startsWith("<svg"));
});

test("XOR is preserved in the overview, SVG and three-valued keep/drop simulations", () => {
  const result = validate("index=x | where a=1 XOR b=2 OR c=3");
  const stage = result.filterStages!.at(-1)!;
  const overview = buildUnifiedFilterOverview(result.filterStages!, "en");
  assert.equal(formatDisplayFormula(overview.matches[0].node), "a = 1 XOR (b = 2 OR c = 3)");
  const keep = buildDisplayFilterTree(stage.root, "where", "keep", "en");
  const drop = buildDisplayFilterTree(stage.root, "where", "drop", "en");
  assert.equal(keep.kind, "xor");
  assert.equal(drop.kind, "not");
  assert.match(renderTopologySvg(result).svg, /XOR/);
  const [a, or] = keep.children!;
  const [b, c] = or.children!;
  const states = new Map<string, boolean>([[a.sourceId, true], [b.sourceId, true], [c.sourceId, true]]);
  assert.equal(evaluateFilterTree(keep, states, "keep").rootValue, false);
  assert.equal(evaluateFilterTree(drop, states, "drop").rootValue, true);
  states.set(a.sourceId, false);
  assert.equal(evaluateFilterTree(keep, states, "keep").rootValue, true);
  states.delete(a.sourceId);
  assert.equal(evaluateFilterTree(keep, states, "keep").rootValue, null);
  assert.equal(evaluateFilterTree(drop, states, "drop").rootValue, null);
});

test("Stage badges and the diagnostics tray count a grouped fact once even on a single line", () => {
  const spl = "index=x | eval a=1 | eval b=2 | eval c=3";
  const r = validate(spl);
  const map = buildStageDiagnosticMap(r);
  assert.equal(map.get(1)?.warnings, 1);
  assert.equal(map.get(2), undefined);
  const row = buildTopologyGraph(r).rows[1];
  assert.equal(row.optimizations + row.warnings, 1);
  const shell = { innerHTML: "", querySelector: () => null, querySelectorAll: () => [] };
  renderDiagnosticsPanel(shell as unknown as HTMLElement, spl, r, { locale: "en", onApplyFix: () => {} });
  assert.equal(shell.innerHTML.match(/data-jump-group="/g)?.length, r.diagnostics!.length);
  assert.doesNotMatch(shell.innerHTML, /data-jump-opt/);
  assert.match(shell.innerHTML, /AutoFix \(2\)/);
  const previewOnly = "index=x or index=y";
  renderDiagnosticsPanel(shell as unknown as HTMLElement, previewOnly, validate(previewOnly),
    { locale: "en", onApplyFix: () => {} });
  assert.doesNotMatch(shell.innerHTML, /data-action="apply-fix"/);
});

test("Nested branch cards map to the parent stage, not the same child index in the main pipeline", () => {
  const r = validate("index=x | fields host | append [search index=y | where a=]");
  assert.ok(r.errors.some(e => e.scopeId === "root/2:0"));
  const map = buildStageDiagnosticMap(r);
  assert.equal(map.get(2)?.errors, 1);
  assert.equal(map.get(1)?.errors ?? 0, 0);
  assert.equal(buildTopologyGraph(r).rows[2].errors, 1);
});
