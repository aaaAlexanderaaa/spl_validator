// Role: Replay original corpus spellings through JSON 1.0 alongside the reduced unit-test variants.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildValidationJsonDict, parseMacrosConf, validate, type ProjectContext,
} from "../src/index.js";

function read(spl: string, context?: ProjectContext, errors: string[] = []) {
  const result = validate(spl, { context });
  const payload = JSON.parse(JSON.stringify(buildValidationJsonDict(result, { warningGroups: "all" })));
  assert.equal(payload.valid, !errors.length, spl);
  assert.deepEqual(payload.errors.map((e: { code: string }) => e.code), errors, spl);
  assert.deepEqual(payload.diagnostics, JSON.parse(JSON.stringify(result.diagnostics)), spl);
  assert.deepEqual(payload.lineage.final_fields, payload.output_schema.fields.map((f: { field: string }) => f.field), spl);
  const stages = result.lineage!.stages;
  return {
    result, stages, last: stages.at(-1)!, fields: result.lineage!.finalFields,
    paths: result.outputSchema!.allFlattenedPaths, schema: result.outputSchema!,
    cards: (reason: string) => result.diagnostics!.filter(g => g.root.reasonId === reason),
  };
}

test("Exact field spellings: strict event schemas, derived columns and isolated lookup headers", () => {
  for (const [spl, input, reads] of [
    ["index=demo | eval z=json_object(\"k\",a.b)", ["a", "b"], ["a", "b"]],
    ["index=x | eval j=json_object(\"k\",host.source)", ["host", "source"], ["host", "source"]],
  ] as const) {
    const { last, paths } = read(spl, { schemaFields: [...input] });
    assert.deepEqual(last.reads, reads);
    assert.deepEqual(paths[0].refs, reads);
  }
  for (const [spl, input, output] of [
    ["index=demo | spath input=_raw path=item.color output=label | table label", ["_raw"], ["label"]],
    ["index=x | spath output=foo path=p.k | table foo", ["host", "source"], ["foo"]],
    ["index=demo | rex \"(?<c>red)\" offset_field=pos | table c pos", ["_raw"], ["c", "pos"]],
    ["index=demo | transaction host | table duration eventcount", ["host"], ["duration", "eventcount"]],
    ["index=x | transaction host | table eventcount", ["host", "source"], ["eventcount"]],
  ] as const) {
    const { fields, stages } = read(spl, { schemaFields: [...input] });
    assert.deepEqual(fields, output);
    assert.ok(output.every(f => stages[1].writes.includes(f)));
  }
  const csv = { name: "demo.csv", fields: ["id", "color"] };
  assert.deepEqual(read("| inputlookup demo.csv WHERE color=\"red\" | table color", { schemaFields: ["host"], lookups: { "demo.csv": csv } }).fields, ["color"]);
  assert.deepEqual(read("| inputlookup demo.csv | table color", { lookups: { demo: { name: "demo", fields: ["host", "color"] } } }).fields, ["color"]);
  const csvLookup = read("index=demo | lookup demo.csv id OUTPUT name", { lookups: { "demo.csv": { name: "demo.csv", fields: ["id", "name"] } } });
  assert.equal(csvLookup.result.warnings.some(w => w.code === "LKP001"), false);
  assert.deepEqual(csvLookup.last.writes, ["name"]);
  const alias = read("index=demo | lookup catalog a AS host b AS source", { lookups: { catalog: { name: "catalog", fields: ["a", "b", "c"] } } });
  assert.deepEqual(alias.last.reads, ["host", "source"]);
  assert.deepEqual(alias.last.writes, ["c"]);
  assert.deepEqual(read("index=demo | eval x='missing.name'", { schemaFields: ["host"] }, ["FLD001"]).last.reads, ["missing.name"]);
});

test("Exact command inputs: reads are not writes; projections and aliases agree across views", () => {
  for (const [spl, reads, writes] of [
    ["index=demo | stats count | bin span=10 count", ["count"], ["count"]], ["index=x | stats count BY host | bin span=10 count", ["count"], ["count"]],
    ["index=demo | stats count | eval _raw=\"red\" | rex \"(?<x>red)\"", ["_raw"], ["x"]], ["index=demo | eval n=1 | foreach n [eval <<FIELD>>_ok=<<FIELD>>+1]", ["n"], ["n_ok"]],
    ["index=demo | eval y=mvmap(results,results*threshold)", ["results", "threshold"], ["y"]], ["index=demo | stats sum(eval(a + b)) AS total", ["a", "b"], ["total"]],
    ["index=demo | rex field=item.name \"(?<tag>red)\"", ["item.name"], ["tag"]], ["index=demo | bin span=10 score AS band", ["score"], ["band"]],
    ["index=demo | eval pre_a=1 | foreach pre_* [eval post_<<MATCHSTR>>=<<FIELD>>]", ["pre_a"], ["post_a"]], ["index=x | rex field=host \"(?<a>x)\" offset_field=span", ["host"], ["a", "span"]],
    ["index=x | bucket span=5m _time AS b", ["_time"], ["b"]],
  ] as const) {
    const { last } = read(spl);
    assert.deepEqual(last.reads, reads, spl);
    assert.deepEqual(last.writes, writes, spl);
  }
  for (const [spl, output] of [
    ["index=demo | eval output=\"ok\" | stats count AS n BY output", ["output", "n"]], ["index=demo | top showcount=false showperc=false host", ["host"]], ["index=demo | rare countfield=n percentfield=p host", ["host", "n", "p"]],
    ["index=x | top countfield=n percentfield=p host", ["host", "n", "p"]], ["index=x | rare showcount=false showperc=false host", ["host"]],
    ["index=demo | fields host | format", ["search"]], ["index=demo | return $host", ["search"]], ["index=x | format", ["search"]], ["index=x | return $host", ["search"]],
  ] as const) assert.deepEqual(read(spl).fields, output, spl);
  for (const spl of ["index=demo | fields - host | search host=red", "index=x | fields - host | eval z=host", "index=x | fields - host | search host=a"]) {
    const row = read(spl);
    assert.deepEqual(row.last.reads, ["host"]);
    assert.equal(row.cards("field.dropped").length, 1);
    assert.ok(!row.fields.includes("host"));
  }
  const repeated = read("index=demo | stats count | eval x=source | where source=\"x\"");
  assert.equal(repeated.cards("field.dropped").length, 2);
  assert.ok(!repeated.fields.includes("source"));
  assert.ok(!read("index=demo splunk_federated_provider=demo").fields.includes("splunk_federated_provider"));
});

test("Exact object, multivalue, branch and opaque-stage inputs preserve uncertainty", () => {
  for (const spl of ["| makeresults | eval p=json_set(json_object(\"a\",\"b\"),\"a.c\",2)", "| makeresults | eval j=json_set(json_object(\"a\",\"b\"),\"a.c\",1)"]) {
    assert.deepEqual(read(spl).paths.map(p => [p.segments, p.literalValue]), [[[{ kind: "key", key: "a" }], "b"]]);
  }
  for (const spl of ["| makeresults | eval p=json_delete(json_object(\"a.b\",1),\"a.b\")", "| makeresults | eval j=json_delete(json_object(\"a.b\",1),\"a.b\")"]) {
    assert.deepEqual(read(spl).paths.map(p => p.segments), [[{ kind: "key", key: "a.b" }]]);
  }
  for (const spl of ["| makeresults | eval p=json_object(\"a.b\",1,\"a\",json_object(\"b\",2))", "| makeresults | eval j=json_object(\"a.b\",1,\"a\",json_object(\"b\",2))"]) {
    const { paths } = read(spl);
    assert.deepEqual(paths.map(p => p.literalValue), [1, 2]);
    assert.ok(paths.every(p => p.collision) && paths[0].pathId !== paths[1].pathId);
  }
  for (const spl of ["index=demo | eval o=case(host=\"x\",json_object(\"a\",1))", "index=x | eval j=case(host=\"x\",json_object(\"a\",1))"]) {
    const { paths, schema } = read(spl);
    assert.equal(paths[0].optional, true);
    assert.equal(schema.jsonFields[0].presence, "may");
  }
  for (const [spl, path] of [["index=demo | eval p=json_object(\"a\",1) | tojson str(p) output_field=z | table z", "z.p"], ["| makeresults | eval j=json_object(\"a\",1) | tojson str(j) output_field=out | table out", "out.j"], ["index=demo | eval p=json_object(\"a\",1) | stats values(p) AS ps | mvexpand ps", "ps.a"]]) {
    assert.deepEqual(read(spl).paths.map(p => p.path), [path]);
  }
  for (const spl of ["index=demo | eval p=json_object(\"n\",1) | `m` | table p", "index=demo | eval data=json_object(\"k\",1) | custom | table data", "index=x | eval j=json_object(\"a\",1) | `demo` | table j", "index=x | eval j=json_object(\"a\",1) | demo_custom | table j"]) {
    const { schema, paths } = read(spl);
    assert.equal(paths[0].optional, true);
    assert.ok(schema.partialReasons?.some(reason => reason.endsWith(":stage_2")));
    assert.equal(schema.jsonFields[0].presence, "unknown");
  }
  for (const [spl, names] of [["| multisearch [search index=a | eval x=1] [search index=b | eval y=2]", ["x", "y"]], ["| multisearch [search index=x | eval a=1] [search index=y | eval b=1]", ["a", "b"]], ["| union [search index=x | eval a=1] [search index=y | eval b=1]", ["a", "b"]]] as const) {
    const { schema } = read(spl);
    for (const name of names) assert.equal(schema.fields.find(f => f.field === name)?.presence, "may");
  }
});

test("Exact fenced and multiline inputs retain positions and comments", () => {
  const first = read("```spl\nindex=demo | `n`\n```", { macros: parseMacrosConf("[n]\ndefinition=eval z=1") });
  assert.equal(first.cards("source.editorFence").length, 1);
  assert.ok(first.fields.includes("z"));
  assert.equal(first.last.start.line, 2);
  const wrapped = read("```spl\n`scope`\n```", { macros: { scope: { name: "scope", args: [], definition: "index=demo\n| eval flag=1" } } });
  assert.equal(wrapped.last.start.line, 2);
  assert.ok(wrapped.fields.includes("flag"));
  assert.equal(read("```spl\nindex=demo ```note``` | where tag=\"x\"\n```").result.filterStages!.at(-1)!.comment, "note");
  assert.equal(read("index=x | map search=\"search index=y\n| fields host\" | where host=\"a\"").last.start.line, 2);
});

test("Exact advice inputs distinguish user-visible facts from legacy subscriptions", () => {
  assert.equal(read("index=demo | mvexpand _raw").cards("mv.internalField").length, 1);
  assert.equal(read("index=demo | where status IN (\"40*\",\"50*\")").cards("where.literalWildcard").length, 1);
  const expanded = read("index=demo | mvexpand labels | where labels=\"red\"");
  assert.ok(!expanded.result.optimizations!.some(o => o.id === "OPT_EARLY_MVEXPAND"));
  assert.equal(expanded.cards("limit.mvexpand").length, 1);
  for (const spl of ["index=demo | eval a=1 | eval b=2 | eval c=3", "index=x | eval a=1 | eval b=2 | eval c=3"]) {
    const cards = read(spl).cards("eval.merge");
    assert.equal(cards.length, 1);
    assert.equal(cards[0].fixIds?.length, 2);
  }
  for (const [spl, term] of [["index=demo \"*blue*\"", "*blue*"], ["index=x \"*demo*\"", "*demo*"]]) {
    const cards = read(spl).cards("search.leadingWildcard");
    assert.equal(cards.length, 1);
    assert.equal(cards[0].root.params?.target, term);
  }
  for (const spl of ["index=demo | join type=left host [search index=aux | fields host]", "index=x | join type=left host [search index=y | fields host]"]) {
    const join = read(spl);
    assert.equal(join.cards("join.inner").length, 0);
    assert.equal(join.cards("limit.join_subsearch").length, 1);
  }
  assert.equal(read("index=x | stats count").cards("group.excludes").length, 0);
  assert.equal(read("index=x | eventstats count AS n BY host").cards("group.enrich").length, 1);
  for (const spl of ["index=demo | demo_command | | stats count", "index=x | demo_custom | | stats count"]) {
    const r = read(spl, undefined, ["SPL006"]);
    assert.equal(r.cards("command.unknown").length, 1);
    assert.equal(r.cards("command.missing").length, 1);
  }
});
