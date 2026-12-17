// Role: Verify typed branch boundaries, merge certainty and scoped origin paths without executing SPL.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { validate, createRegistry } from "../src/index.js";
import { lineageForScope } from "../src/analyzer/lineage.js";
import { fieldTransferFor } from "../src/analyzer/fieldTransfer.js";

function checked(spl: string) {
  const result = validate(spl);
  assert.ok(result.is_valid && result.lineage && result.ast && result.outputSchema, JSON.stringify(result.errors));
  const { ast, lineage, outputSchema } = result;
  const transfer = fieldTransferFor(ast, spl, { lineage });
  assert.equal(fieldTransferFor(ast, spl, { lineage }), transfer, "reuses the exact analysis");
  assert.deepEqual(lineage.finalFields, [...transfer.final.keys()]);
  assert.deepEqual(lineage.finalFields, outputSchema.fields.map((f) => f.field));
  for (const path of outputSchema.allFlattenedPaths) assert.ok(transfer.final.has(path.rootField));
  for (const stage of lineage.stages) {
    for (const [field, presence] of Object.entries(stage.presence ?? {})) {
      if (presence === "must") assert.ok(stage.activeFields.includes(field));
      if (presence === "absent") assert.ok(!stage.activeFields.includes(field));
    }
  }
  return { ast, lineage, outputSchema, transfer, result };
}

describe("Branch ownership, value IDs and field visibility", () => {
  it("R1 F-081: predicate branches expose the projected conditions, not private assignments", () => {
    const { lineage } = checked("index=demo [search index=aux | eval side=1 | fields host]");
    assert.ok(lineage.stages[0]!.reads.includes("host"));
    assert.ok(!lineage.stages[0]!.reads.includes("side"));
    assert.ok(!lineage.finalFields.includes("side"));
    const branch = lineage.branchStages?.["root/0:0"];
    assert.ok(branch?.[1]?.writes.includes("side"));
    assert.ok(!branch?.at(-1)?.activeFields.includes("side"));
  });

  it("R1 F-082: union retains both alternative objects, neither subkey is certain", () => {
    const { lineage, outputSchema } = checked(
      '| union [| makeresults | eval p=json_object("a",1)] [| makeresults | eval p=json_object("b",2)]',
    );
    assert.ok(lineage.finalFields.includes("p"));
    assert.deepEqual(outputSchema.allFlattenedPaths.map((p) => p.path).sort(), ["p.a", "p.b"]);
    assert.ok(outputSchema.allFlattenedPaths.every((p) => p.optional));
    const inputs = lineage.edges.filter((e) => e.toNodeId === lineage.stages[0]!.activeValueIds!.p);
    assert.equal(new Set(inputs.map((e) => e.fromNodeId)).size, 2);
  });

  it("R1 F-083: inherited appendpipe adds a row alternative rather than mutating the original rows", () => {
    const { outputSchema, transfer } = checked(
      'index=demo | eval p=json_object("a",1) | appendpipe [eval p=json_object("b",2)] | table p',
    );
    const append = transfer.stages[2]!;
    assert.equal(append.branches[0]!.stages[0]!.before.get("p"), append.before.get("p"));
    assert.notEqual(append.after.get("p"), append.before.get("p"));
    assert.deepEqual(outputSchema.allFlattenedPaths.map((p) => [p.path, p.optional]), [["p.a", true], ["p.b", true]]);
  });

  it("R1 F-084: qualified join sides have separate key scopes and the right projection contributes columns", () => {
    const { lineage } = checked("index=demo | join left=L right=R where L.host=R.site [search index=aux | fields site color]");
    const stage = lineage.stages[1]!;
    assert.deepEqual(stage.reads, ["host"]);
    assert.deepEqual(stage.branchReads, [{ scopeId: "root/1:0", fields: ["site"] }]);
    assert.ok(stage.writes.includes("color"));
    assert.ok(lineage.finalFields.includes("color"));
    assert.ok(!lineage.finalFields.includes("R.site"));
    assert.ok(!lineage.finalFields.includes("L.host"));
  });

  it("R1 F-085: concrete foreach targets bind to their inherited values", () => {
    const { lineage } = checked("index=x | eval n=1 | foreach n [eval <<FIELD>>_ok=<<FIELD>>+1]");
    assert.deepEqual(lineage.stages[2]!.reads, ["n"]);
    assert.deepEqual(lineage.stages[2]!.writes, ["n_ok"]);
    assert.deepEqual(lineage.outputOrigins.n_ok!.rootFields, ["n"]);
    assert.ok(!lineage.finalFields.some((f) => f.includes("<<")));
    assert.ok(!lineage.stages[2]!.opaque);
  });

  it("R1 F-152: matching fragments instantiate per bound field while unknown matches remain open", () => {
    const { lineage } = checked("index=x | eval pre_a=host, pre_b=source | foreach pre_* [eval post_<<MATCHSTR>>=<<FIELD>>]");
    assert.deepEqual(lineage.stages[2]!.writes, ["post_a", "post_b"]);
    assert.deepEqual(lineage.outputOrigins.post_a!.rootFields, ["host"]);
    assert.deepEqual(lineage.outputOrigins.post_b!.rootFields, ["source"]);
    assert.ok(!lineage.finalFields.some((f) => f.includes("*") || f.includes("<<")));
    assert.equal(lineage.stages[2]!.knownOut, false);
    const parts = checked("index=x | eval x_aa_b_cc=1 | foreach x_*_b_* [eval <<MATCHSEG1>>_<<MATCHSEG2>>=<<FIELD>>]");
    assert.deepEqual(parts.lineage.stages[2]!.writes, ["aa_cc"]);
  });

  it("R1 F-153 / R2 F-090 / R2 F-091: multisearch and union only guarantee fields provided by every input", () => {
    for (const verb of ["union", "multisearch"]) {
      const { lineage } = checked("| " + verb + " [search index=x | eval a=1] [search index=y | eval b=1]");
      const stage = lineage.stages[0]!;
      assert.deepEqual(stage.branchScopes, ["root/0:0", "root/0:1"]);
      assert.ok(lineage.finalFields.includes("a") && lineage.finalFields.includes("b"));
      assert.equal(stage.presence!.a, "may");
      assert.equal(stage.presence!.b, "may");
      assert.ok(!lineage.branchStages!["root/0:0"]!.at(-1)!.activeFields.includes("b"));
    }
  });

  it("R2 F-093: appendcols is positional and only overwrites collisions when requested", () => {
    const { lineage } = checked("index=x | table host | appendcols [search index=y | eval b=1 | table b]");
    assert.deepEqual(lineage.finalFields, ["host", "b"]);
    assert.equal(lineage.stages[2]!.presence!.b, "may");
    for (const override of ["false", "true"]) {
      const q = "index=x | eval k=host | table k | appendcols override=" + override +
        " [search index=y | eval k=source | table k]";
      const roots = checked(q).lineage.outputOrigins.k!.rootFields;
      assert.deepEqual(roots, override === "true" ? ["host", "source"] : ["host"]);
    }
  });

  it("R2 F-094: appendpipe aggregates the current table without losing the left column", () => {
    const spl = "index=x | stats count AS n | appendpipe [stats sum(n) AS total]";
    const { ast, lineage, transfer, result } = checked(spl);
    assert.deepEqual(lineage.finalFields, ["n", "total"]);
    assert.deepEqual(lineage.outputOrigins.total!.rootFields, ["n"]);
    assert.deepEqual(lineage.stages[2]!.presence, { n: "may", total: "may" });
    assert.ok(!result.issues.some((e) => e.code === "FLD001" || e.code === "LIN001"));
    const local = lineageForScope(lineage, "root/2:0");
    assert.ok(local);
    const branch = fieldTransferFor(ast.commands[2]!.subsearch!.pipeline!, spl, { lineage: local });
    assert.equal(branch, transfer.stages[2]!.branches[0]);
    assert.equal(branch.stages[0]!.before.get("n"), transfer.stages[1]!.after.get("n"));
  });

  it("nested missing-field evidence stays in its own scope", () => {
    const spl = "index=x | append [search index=y | append [search index=z | eval private_temp=absent]]";
    const result = validate(spl, { schemaFields: new Set(["host"]) });
    const issues = result.errors.filter((e) => e.code === "FLD001");
    assert.deepEqual(issues.map((e) => e.scopeId), ["root/1:0/1:0"]);
    assert.deepEqual(issues[0]!.params?.fields, ["absent"]);
    assert.ok(!result.lineage!.stages[1]!.reads.includes("absent"));
  });

  it("a scalar branch exports a value dependency, not an event column", () => {
    const { lineage } = checked("index=x | eval n=[search index=y | eval temp=host | return $temp] | table n");
    assert.deepEqual(lineage.finalFields, ["n"]);
    assert.deepEqual(lineage.outputOrigins.n!.rootFields, ["host"]);
    assert.ok(!lineage.stages[1]!.reads.includes("temp"));
    assert.ok(!lineage.stages[1]!.activeFields.includes("search"));
  });

  it("simultaneous renames read the pre-command snapshot, not new destinations", () => {
    const { lineage } = checked("index=x | rename host AS source, source AS other | table source other");
    assert.deepEqual(lineage.outputOrigins.source!.rootFields, ["host"]);
    assert.deepEqual(lineage.outputOrigins.other!.rootFields, ["source"]);
    assert.ok(!lineage.finalFields.includes("host"));
  });

  it("wildcard drop evidence prevents later projections from reviving removed fields", () => {
    const { lineage } = checked("index=x | eval pre_a=1 | fields - pre_* | eval y=pre_a | table pre_a y");
    assert.deepEqual(lineage.finalFields, ["y"]);
    assert.deepEqual(lineage.diagnostics.map((d) => d.droppedByStage), [2, 2]);
    assert.ok(!lineage.stages[3]!.activeFields.includes("pre_a"));
  });

  it("registry aliases affect this transfer and its children, not subsequent analyses", () => {
    const registry = createRegistry({ customPacks: [{ name: "local", aliases: { demo_bin: "bin" } }] });
    const spl = "index=x | append [search index=y | demo_bin span=5m _time AS bucketed]";
    const first = validate(spl, { registry });
    assert.ok(first.lineage!.finalFields.includes("bucketed"));
    assert.equal(first.lineage!.branchStages!["root/1:0"]![1]!.canonicalCommand, "bin");
    assert.ok(!validate(spl).lineage!.finalFields.includes("bucketed"));
  });

  it("known named inputs supply lookup columns but the dataset token itself is not a read", () => {
    const context = {
      lookups: {
        left_set: { name: "left_set", fields: ["host", "n"] },
        right_set: { name: "right_set", fields: ["host", "p"] },
      },
    };
    const joined = validate("index=x | join host inputlookup:right_set", { context });
    assert.equal(joined.is_valid, true);
    assert.deepEqual(joined.lineage!.stages[1]!.reads, ["host"]);
    assert.deepEqual(joined.lineage!.outputOrigins.p!.externalSources, ["lookup:right_set"]);
    const union = validate("| union inputlookup:left_set inputlookup:right_set", { context });
    assert.deepEqual(union.lineage!.finalFields, ["host", "n", "p"]);
    assert.equal(union.lineage!.stages[0]!.presence!.p, "may");
    assert.ok(!validate("index=x | join host inputlookup:right_set").lineage!.finalFields.includes("p"));
  });

  it("field checks reach deep scopes once, even beyond the configured subsearch advisory depth", () => {
    let spl = "search index=z | eval leaf=missing";
    for (let i = 0; i < 12; i++) spl = "search index=x | append [" + spl + "]";
    const result = validate(spl, { schemaFields: new Set(["host"]) });
    const errors = result.errors.filter((e) => e.code === "FLD001");
    assert.deepEqual(errors.map((e) => e.scopeId), ["root" + "/1:0".repeat(12)]);
    assert.equal(spl.slice(errors[0]!.start.offset, errors[0]!.end.offset), "eval leaf=missing");
    assert.equal(result.lineage!.stages.at(-1)!.presence!.leaf, "may");
  });

  it("concrete foreach collections bind ITEM and ITER in order without exposing placeholders", () => {
    for (const [fn, mode] of [["json_array", "json_array"], ["mvappend", "multivalue"]]) {
      const spl = "| makeresults | eval items=" + fn + "(10,20) | foreach mode=" + mode +
        " items [eval value=<<ITEM>>, ordinal=<<ITER>>]";
      const { transfer, lineage } = checked(spl);
      const stage = transfer.stages[2]!;
      assert.equal(stage.branches.length, 2);
      assert.equal(transfer.final.get("value")!.constant, 20);
      assert.equal(transfer.final.get("ordinal")!.constant, 1);
      assert.ok(!lineage.finalFields.some((f) => f.includes("<<")));
    }
  });
});
