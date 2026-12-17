// Role: Validate all eight sanitized classic scenarios at the package boundary, without an instance.
import { readFileSync } from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { validate } from "../src/index.js";

const scenarios = JSON.parse(readFileSync(new URL("./fixtures/classic-seeds.json", import.meta.url), "utf8")) as string[];
assert.equal(scenarios.length, 8);

function review(n: number, expected: string[], diagnostic: string) {
  const spl = scenarios[n - 1];
  const r = validate(spl);
  const lineage = r.lineage!;
  const schema = r.outputSchema!;
  const stages = lineage.stages;
  assert.deepEqual(r.errors.map(e => e.code), expected);
  assert.equal(r.is_valid, expected.length === 0);
  assert.deepEqual(schema.fields.map(f => f.field), lineage.finalFields);
  assert.equal(stages.length, r.ast!.commands.length);
  for (const [i, s] of stages.entries()) {
    assert.equal(s.stageIndex, i);
    assert.ok(s.start.offset < s.end.offset && s.end.offset <= spl.length);
    const source = spl.slice(s.start.offset, s.end.offset);
    if (i || s.command !== "search") assert.ok(source.startsWith(s.command));
    assert.equal(s.start.line, spl.slice(0, s.start.offset).split("\n").length);
  }
  const issues = [...r.errors, ...r.warnings];
  assert.ok(issues.some(d => d.reasonId === diagnostic), diagnostic);
  for (const d of issues) {
    assert.ok(d.start.offset <= d.end.offset && d.end.offset <= spl.length);
    assert.ok(r.diagnostics!.some(group => group.codes?.includes(d.code)));
  }
  return { spl, r, lineage, stages, schema, paths: schema.allFlattenedPaths };
}

test("Seed 1: multiline rex, repeated comments, literal dotted JSON key and unresolved macro", () => {
  const { spl, stages, paths, r } = review(1, [], "macro.expression");
  assert.deepEqual(stages[1].reads, ["columns.tls.hostname"]);
  assert.deepEqual(stages[1].writes, ["tag"]);
  assert.match(spl.slice(stages[1].start.offset, stages[1].end.offset), /\n\|LS\n\|SIZE/);
  assert.deepEqual(paths.map(k => k.path), ["body.tag", "body.ts", "body.id.orig_h", "body.pid", "body.path"]);
  assert.deepEqual(paths[2].segments, [{ kind: "key", key: "id.orig_h" }]);
  assert.ok(!r.warnings.some(w => w.code === "BEST009"));
});

test("Seed 2: bare dots concatenate, including operands adjacent to function calls", () => {
  const { stages, lineage, paths } = review(2, [], "field.maybeMissing");
  assert.deepEqual(stages[1].reads, [
    "forwarding_ts", "event_time", "event_type", "orig_host", "src_ip", "src_port", "dest_ip", "dest_port",
  ]);
  assert.deepEqual(lineage.finalFields, ["_time", "artifact_id", "src_ip"]);
  assert.equal(paths.length, 0);
});

test("Seed 3: nested scalar return does not leak branch-only fields", () => {
  const { r, stages, lineage, spl } = review(3, [], "limit.subsearch");
  const branch = lineage.branchStages!["root/1:0"];
  assert.equal(branch.length, 8);
  assert.deepEqual(branch.at(-1)!.reads, ["hit_query_full"]);
  assert.equal(spl.slice(branch.at(-1)!.start.offset, branch.at(-1)!.end.offset), "return $hit_query_full");
  assert.deepEqual(stages[1].reads, []);
  assert.deepEqual(stages[1].writes, ["rule_ids"]);
  assert.deepEqual(stages[2].reads, ["rule_ids"]);
  assert.equal(r.ast!.commands[1].subsearch?.role, "scalar");
  assert.ok(!lineage.finalFields.includes("hit_query_full"));
});

test("Seed 4: adjacent IN strings report the separator, not an unclosed comment", () => {
  const { spl, r, stages } = review(4, ["SPL011"], "search.inSeparator");
  const error = r.errors[0];
  assert.equal(spl.slice(error.start.offset, error.end.offset), '"*.beta.example"');
  assert.ok(stages[0].reads.includes("Target.Network.DNS{}"));
  assert.deepEqual(validate(spl.slice(0, error.start.offset) + "," + spl.slice(error.start.offset)).errors, []);
});

test("Seed 5: nested search, streaming branches and one instantiated foreach output", () => {
  const { lineage, stages } = review(5, [], "limit.subsearch");
  assert.equal(lineage.branchStages!["root/0:0/0:0"][0].command, "inputlookup");
  assert.deepEqual(stages[2].reads, ["count"]);
  assert.deepEqual(stages[2].writes, ["count_flag"]);
  assert.deepEqual(lineage.finalFields, ["user", "count", "ips", "count_flag"]);
});

test("Seed 6: qualified tstats fields, wildcard rename, concatenation and macro arguments", () => {
  const { stages, r, lineage } = review(6, [], "events.filter");
  assert.deepEqual(stages[0].reads, ["Processes.process_name", "Processes.dest", "Processes.user", "_time"]);
  assert.equal(r.ast!.commands[0].options.span, "5m");
  assert.deepEqual(stages[1].writes, ["dest", "user"]);
  assert.deepEqual(stages[2].reads, ["dest", "user"]);
  assert.deepEqual(stages[2].writes, ["key", "alt_key"]);
  assert.ok(!lineage.finalFields.includes("dest.user"));
});

test("Seed 7: derived object, branch optionality and array index identity survive table", () => {
  const { stages, lineage, paths, schema } = review(7, [], "spath.cost");
  assert.deepEqual(stages[1].reads, ["_raw"]);
  assert.deepEqual(stages[1].writes, ["actor_name"]);
  assert.deepEqual(lineage.finalFields, ["_time", "host", "out"]);
  assert.deepEqual(paths.filter(p => p.path.startsWith("out.meta.")).map(p => [p.path, !!p.optional]), [
    ["out.meta.env", false], ["out.meta.actor", false], ["out.meta.escalate", false], ["out.meta.score", true],
  ]);
  assert.equal(new Set(paths.filter(p => p.path === "out.tags[]").map(p => p.pathId)).size, 2);
  assert.deepEqual(schema.assignmentSnapshots!.map(s => s.field), ["meta", "meta", "out"]);
});

test("Seed 8: command-named fields, globbed paths and sed mutations are not option noise", () => {
  const { stages, lineage, r, paths } = review(8, [], "group.excludes");
  assert.deepEqual(stages[0].reads, ["index", "format", "type", "output", "path"]);
  assert.deepEqual(stages[1].reads, ["cmdline"]);
  assert.deepEqual(stages[1].writes, ["cmdline"]);
  assert.deepEqual(stages[2].reads, ["host", "cmdline"]);
  assert.deepEqual(lineage.finalFields, ["by", "output", "where"]);
  assert.equal(paths.length, 0);
  assert.ok(!r.optimizations!.some(o => o.id === "OPT_EARLY_REX"));
});
