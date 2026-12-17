// Role: SPL1 JSON path, conditional, mutation, conversion and versioned snapshot regressions.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  analyzeOutputSchema, collectStageJsonSchemas, flattenJsonSchemaNode, parseMacrosConf,
  remapOutputSchemaOffsets, validate,
} from "../src/index.js";
import type { JsonSchemaNode, OutputSchemaSummary } from "../src/index.js";

function output(spl: string): OutputSchemaSummary {
  const result = validate(spl);
  assert.equal(result.is_valid, true, spl + ": " + result.errors.map((e) => e.message).join("; "));
  const schema = result.outputSchema;
  assert.ok(schema && result.lineage && result.ast);
  assert.ok(!schema.partialReasons?.includes("schema_incomplete"));
  assert.deepEqual(schema.fields.map((f) => f.field), result.lineage.finalFields);
  assert.equal(new Set(schema.allFlattenedPaths.map((p) => p.pathId)).size, schema.allFlattenedPaths.length);
  return schema;
}

function paths(spl: string) {
  return output(spl).allFlattenedPaths.map((p) => p.path);
}

function object(node: JsonSchemaNode | undefined) {
  assert.ok(node?.kind === "object", "expected an object, got " + node?.kind);
  return node;
}

function keys(node: JsonSchemaNode | undefined) {
  return object(node).properties.map((k) => k.key);
}

describe("typed JSON updates, reads and identity", () => {
  it("R1 F-104 / R2 F-077: create a missing parent but never replace a conflicting scalar", () => {
    for (const [target, n] of [["p", 2], ["j", 1]]) {
      const spl = '| makeresults | eval ' + target + '=json_set(json_object("a","b"),"a.c",' + n + ')';
      const flat = output(spl).allFlattenedPaths;
      assert.deepEqual(flat.map((p) => [p.path, p.literalValue]), [[target + ".a", "b"]]);
      assert.deepEqual(paths(spl.replace('"a","b"', '"other","b"')), [target + ".other", target + ".a.c"]);
    }
  });

  it("R1 F-105: an indexed write replaces one item; out-of-bounds never creates phantom items", () => {
    const spl = '| makeresults | eval p=json_set(json_object("a",json_array(1,2)),"a{0}",9)';
    const flat = output(spl).allFlattenedPaths;
    assert.deepEqual(flat.map((p) => p.literalValue), [9, 2]);
    assert.deepEqual(flat.map((p) => p.segments[1]), [{ kind: "index", index: 0 }, { kind: "index", index: 1 }]);
    assert.ok(flat.every((p) => p.path === "p.a[]" && p.collision));
    assert.deepEqual(output(spl.replace("{0}", "{8}")).allFlattenedPaths.map((p) => p.literalValue), [1, 2]);
  });

  it("R1 F-106 / R2 F-076: delete follows nested paths, never a coincidental dotted key", () => {
    for (const target of ["p", "j"]) {
      const spl = '| makeresults | eval ' + target + '=json_delete(json_object("a.b",1),"a.b")';
      assert.deepEqual(keys(output(spl).jsonFields[0]?.schema), ["a.b"]);
      const both = output(spl.replace('"a.b",1', '"a.b",1,"a",json_object("b",2,"c",3)'));
      assert.deepEqual(both.allFlattenedPaths.map((p) => p.literalValue), [1, 3]);
      assert.ok(both.allFlattenedPaths.every((p) => !p.collision));
    }
  });

  it("R1 F-107 / R2 F-078 / R2 F-079: only existing append/extend targets can grow", () => {
    assert.deepEqual(paths('| makeresults | eval p=json_append(json_object("a",1),"z",9)'), ["p.a"]);
    assert.deepEqual(paths('| makeresults | eval j=json_append(json_object("a",1),"b",2)'), ["j.a"]);
    assert.deepEqual(paths('| makeresults | eval j=json_extend(json_object("a",1),"b",json_array(2))'), ["j.a"]);
    const prefix = '| makeresults | eval j=';
    const args = '(json_object("a",1),"a",json_array(2,3))';
    assert.deepEqual(paths(prefix + "json_append" + args), ["j.a[]", "j.a[][]", "j.a[][]"]);
    assert.deepEqual(paths(prefix + "json_extend" + args), ["j.a[]", "j.a[]", "j.a[]"]);
  });

  it("R1 F-108 / R2 F-075: dotted literals and nested members keep both values and stable path IDs", () => {
    for (const target of ["p", "j"]) {
      const spl = '| makeresults | eval ' + target + '=json_object("a.b",1,"a",json_object("b",2))';
      const flat = output(spl).allFlattenedPaths;
      assert.deepEqual(flat.map((k) => [k.path, k.literalValue]), [[target + ".a.b", 1], [target + ".a.b", 2]]);
      assert.deepEqual(flat.map((k) => k.segments), [
        [{ kind: "key", key: "a.b" }], [{ kind: "key", key: "a" }, { kind: "key", key: "b" }],
      ]);
      assert.ok(flat.every((k) => k.collision && k.pathId));
      assert.notEqual(flat[0]!.pathId, flat[1]!.pathId);
      assert.deepEqual(output(spl.replace(",1,", ",8,")).allFlattenedPaths.map((k) => k.pathId), flat.map((k) => k.pathId));
    }
  });

  it("distinguishes dynamic, literal, representative and indexed array segments, including root collisions", () => {
    const flat = output('index=x | eval j=json_object("tag",1,tag,2,"a[]",3,"a",mv_to_json_array(host))').allFlattenedPaths;
    assert.deepEqual(flat.map((p) => p.segments.at(-1)?.kind), ["key", "dynamic", "key", "each"]);
    assert.ok(flat.every((p) => p.collision));
    assert.ok(flat[1]?.dynamic && flat[1].optional && !flat[0]?.dynamic);
    const cross = output("| makeresults | eval 'a.b'=json_object(\"c\",1),a=json_object(\"b\",json_object(\"c\",2))");
    assert.ok(cross.allFlattenedPaths.length === 2 && cross.allFlattenedPaths.every((p) => p.collision));
    const empty = flattenJsonSchemaNode("j", { kind: "object", properties: [] });
    assert.deepEqual(empty, []);
  });

  it("R1 F-112: path and exact reads preserve the right subtree and respect projection", () => {
    const spl = '| makeresults | eval p=json_object("a",json_object("b",2)),q=json_extract(p,"a") | table q';
    assert.deepEqual(paths(spl), ["q.b"]);
    const both = '| makeresults | eval p=json_object("a.b",json_object("flat",1),"a",json_object("b",json_object("nested",2)))';
    const read = both + ',q=json_extract(p,"a.b"),r=json_extract_exact(p,"a.b") | table q r';
    assert.deepEqual(paths(read), ["q.nested", "r.flat"]);
    assert.deepEqual(paths(spl.replace('p,"a"', 'p,"missing"')), []);
  });

  it("R1 F-113: JSON key array is not a subsearch; deletion does not mutate the source", () => {
    const spl = '| makeresults | eval p=json_object("a",1,"b",2),q=json_delete(p,["a","b"]) | table q';
    const result = validate(spl);
    assert.equal(result.is_valid, true);
    assert.ok(!result.warnings.some((w) => w.code === "BEST010"));
    assert.deepEqual(keys(result.outputSchema?.jsonFields[0]?.schema), []);
    assert.deepEqual(paths(spl.replace("table q", "table p q")), ["p.a", "p.b"]);
  });

  it("R1 F-127 / R2 F-029 / R2 F-027: invalid input never advertises a fabricated key or array", () => {
    const bad = [
      'index=demo | eval x=json_extend(json_object("a",1),"a",2)',
      '| makeresults | eval j=json_extend(json_object("a",1),"a",2)',
      '| makeresults | eval j=json_object("a")',
    ];
    for (const [i, spl] of bad.entries()) {
      const result = validate(spl);
      assert.equal(result.is_valid, false);
      assert.ok(result.outputSchema);
      assert.ok(!result.outputSchema.allFlattenedPaths.some((p) => i === 2 || p.path.endsWith("[]")));
    }
    assert.deepEqual(paths('| makeresults | eval j=json_object("a",null())'), ["j.a"]);
  });

  it("R1 F-170: isolate the multi-pair json_set_exact conflict without blanket rejection", () => {
    const spl = 'index=demo | eval p=json_set_exact(json_object(),"a",1,"b",2)';
    const schema = output(spl);
    assert.equal(schema.jsonFields[0]?.schema?.kind, "union");
    assert.ok(schema.partialReasons?.includes("json_set_exact_multi_pair_doc_conflict"));
    assert.equal(schema.allFlattenedPaths.length, 2);
    assert.ok(schema.allFlattenedPaths.every((k) => k.optional));
    const certain = output(spl.replace('"a",1,"b",2', '"a.b",1'));
    assert.deepEqual(keys(certain.jsonFields[0]?.schema), ["a.b"]);
    assert.ok(!certain.partialReasons?.includes("json_set_exact_multi_pair_doc_conflict"));
  });
});

describe("reachable values and missing SPL fields", () => {
  it("R1 F-109: coalesce stops at the first known non-null result", () => {
    const spl = '| makeresults | eval p=coalesce(json_object("a",1),json_object("b",2))';
    const flat = output(spl).allFlattenedPaths;
    assert.deepEqual(flat.map((p) => p.path), ["p.a"]);
    assert.ok(!flat[0]!.optional);
    assert.deepEqual(paths(spl.replace('json_object("a",1)', "null()")), ["p.b"]);
    assert.deepEqual(paths(spl.replace('json_object("a",1)', '"text"')), []);
  });

  it("R1 F-110 / R2 F-080: no fallback case means a missing field, not a required key", () => {
    for (const [index, target] of [["demo", "o"], ["x", "j"]]) {
      const spl = "index=" + index + " | eval " + target + '=case(host="x",json_object("a",1))';
      const schema = output(spl);
      assert.equal(schema.jsonFields[0]?.presence, "may");
      assert.deepEqual(schema.allFlattenedPaths.map((p) => [p.path, p.optional]), [[target + ".a", true]]);
      assert.deepEqual(paths(spl.replace('host="x"', "false()")), []);
      const fallback = output(spl.slice(0, -1) + ',true(),json_object("b",2))');
      assert.deepEqual(fallback.allFlattenedPaths.map((p) => p.path), [target + ".a", target + ".b"]);
    }
  });

  it("R1 F-111 / R2 F-081: mixed objects and scalars keep both alternatives", () => {
    for (const [spl, key] of [
      ['index=demo | eval p=if(a=1,json_object("x",1),"plain")', "p.x"],
      ['index=x | eval j=if(host="x",json_object("a",1),0)', "j.a"],
    ] as const) {
      const schema = output(spl);
      const node = schema.jsonFields[0]?.schema;
      assert.ok(node?.kind === "union");
      assert.deepEqual(node.variants.map((v) => v.kind), ["object", "literal"]);
      assert.deepEqual(schema.allFlattenedPaths.map((p) => [p.path, p.optional]), [[key, true]]);
      assert.deepEqual(paths(spl.replace(/if\([^,]+,/, "if(false(),")), []);
    }
    const literal = output('| makeresults | eval j=json_object("a",null())').allFlattenedPaths[0]!;
    assert.equal(literal.literalValue, null);
    assert.ok(!literal.optional);
  });
});

describe("per-assignment snapshots and coordinate ownership", () => {
  it("R2 F-116: repeated writes remain individually addressable; the old stage map is last-write only", () => {
    const spl = '| makeresults | eval j=json_object("a",1),j=json_object("b",2)';
    const result = validate(spl);
    assert.ok(result.ast && result.outputSchema && result.is_valid);
    const snapshots = result.outputSchema.assignmentSnapshots!;
    assert.deepEqual(snapshots.map((s) => [s.scopeId, s.stageIndex, s.assignmentIndex, s.field, ...keys(s.schema)]), [
      ["root", 1, 0, "j", "a"], ["root", 1, 1, "j", "b"],
    ]);
    assert.notEqual(snapshots[0]?.valueId, snapshots[1]?.valueId);
    assert.deepEqual(result.outputSchema.allFlattenedPaths.map((k) => k.path), ["j.b"]);
    assert.deepEqual(keys(collectStageJsonSchemas(result.ast, spl).get(1)?.get("j")), ["b"]);
    const plain = output(spl + ",j=1");
    assert.equal(plain.assignmentSnapshots?.at(-1)?.schema, undefined);
    assert.deepEqual(plain.jsonFields, []);
  });

  it("reads the previous ValueId, not a future same-stage assignment of the same field", () => {
    const schema = output('index=x | eval a=host,b=json_object("v",a),a=source | table b');
    const field = object(schema.jsonFields[0]?.schema).properties[0]?.value;
    assert.ok(field?.kind === "field");
    assert.deepEqual(field.originFields, ["host"]);
    assert.ok(!field.originFields.includes("source"));
  });

  it("remaps shared snapshots exactly once and retains the expanded half-open offsets", () => {
    const spl = 'index=x | eval j=json_object("k",1) | table j';
    const schema = output(spl);
    const member = object(schema.jsonFields[0]?.schema).properties[0]!;
    const offset = member.start!.offset;
    const shift = (n: number) => ({ line: 1, column: n + 4, offset: n + 3 });
    remapOutputSchemaOffsets(schema, shift);
    remapOutputSchemaOffsets(schema, shift);
    assert.equal(member.start?.offset, offset + 3);
    assert.equal(member.expandedStart?.offset, offset);
    const macros = parseMacrosConf('[b]\ndefinition = eval z=json_object("k",a)');
    const source = "index=demo | " + String.fromCharCode(96) + "b" + String.fromCharCode(96) + ' | where z="a"';
    const result = validate(source, { context: { macros } });
    const snapshot = result.outputSchema?.assignmentSnapshots?.find((s) => s.field === "z");
    assert.ok(snapshot?.start && snapshot.end && snapshot.expandedStart && snapshot.expandedEnd);
    assert.equal(source.slice(snapshot.start.offset, snapshot.end.offset), String.fromCharCode(96) + "b" + String.fromCharCode(96));
    assert.ok(snapshot.expandedEnd.offset > snapshot.end.offset);
  });

  it("a bounded or partial analysis is not indistinguishable from proven empty output", () => {
    const spl = '| makeresults | eval p=json_object("a",json_object("b",2),"c",3)';
    const result = validate(spl);
    assert.ok(result.ast);
    const short = analyzeOutputSchema(result.ast, spl, { maxNodes: 2, lineage: result.lineage });
    assert.ok(short.partialReasons?.includes("node_budget_exceeded"));
    const shallow = analyzeOutputSchema(result.ast, spl, { maxDepth: 1 });
    assert.ok(shallow.partialReasons?.includes("max_depth_exceeded"));
    assert.deepEqual(paths(spl), ["p.a.b", "p.c"]);
  });
});
