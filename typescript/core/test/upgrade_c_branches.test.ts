// Role: Exercise bracket classification, branch entry conditions and recursive per-scope validation.
import assert from "node:assert/strict";
import test from "node:test";
import { validate, type Expression } from "../src/index.js";

function success(query: string) {
  const r = validate(query);
  assert.equal(r.is_valid, true, query + ": " + JSON.stringify(r.errors));
  assert.ok(r.ast);
  return r;
}

function fails(query: string, reason: string, scope?: string) {
  const r = validate(query);
  assert.equal(r.is_valid, false, query);
  assert.deepEqual(r.errors.map(e => e.reasonId), [reason], query);
  if (scope) assert.equal(r.errors[0]!.scopeId, scope);
  return r;
}

const invalid: [string, string, string, string, string?][] = [
  ["R1 F-028", "subsearch.first", "index=demo [search index=aux [| stats count] | fields host]",
    "index=demo [search index=aux [search index=other | stats count] | fields host]", "root/0:0/0:0"],
  ["R2 F-039", "subsearch.first", "index=x [search index=y [| stats count] | fields host]",
    "index=x [search index=y [| makeresults | stats count] | fields host]", "root/0:0/0:0"],
  ["R1 F-029", "function.arity",
    "index=demo | eval a=[search index=x | return $x],b=[search index=y | eval c=lower(1,2) | return $c]",
    "index=demo | eval a=[search index=x | return $x],b=[search index=y | eval c=lower(y) | return $c]", "root/1:1"],
  ["R2 F-040", "function.arity",
    "index=x | eval a=[| inputlookup d.csv | return $x],b=[| inputlookup d.csv | eval y=upper() | return $y]",
    "index=x | eval a=[| inputlookup d.csv | return $x],b=[| inputlookup d.csv | eval y=upper(x) | return $y]", "root/1:1"],
  ["R1 F-032", "command.branch", "index=demo | append", "index=demo | append [search index=aux]"],
  ["R2 F-044", "command.branch", "index=x | append", "index=x | append [| makeresults]"],
  ["R1 F-033", "sequence.appendcols", "index=demo | appendcols [search index=aux]",
    "index=demo | stats count | appendcols [search index=aux]"],
  ["R2 F-045", "sequence.appendcols", "index=x | appendcols [search index=y]",
    "index=x | chart count BY host | appendcols [search index=y]"],
  ["R1 F-034", "command.branch", "| multisearch [search index=a]", "| multisearch [search index=a] [search index=b]"],
  ["R2 F-041", "command.branch", "| multisearch [search index=x]", "| multisearch [search index=x] [search index=y]"],
  ["R1 F-035", "subsearch.streaming", "| multisearch [search index=a | stats count] [search index=b]",
    "| union [search index=a | stats count] [search index=b]", "root/0:0"],
  ["R2 F-042", "subsearch.streaming", "| multisearch [search index=x | stats count] [search index=y]",
    "| multisearch [search index=x | eval n=1] [search index=y]", "root/0:0"],
  ["R1 F-036", "foreach.mode", "index=demo | foreach mode=multivalue tags [stats count]",
    "index=demo | foreach mode=multivalue tags [eval n=<<ITEM>>]", "root/1:0"],
  ["R2 F-043", "foreach.mode", "index=x | foreach mode=multivalue a [stats count]",
    "index=x | foreach mode=multivalue a [eval n=<<ITEM>>]", "root/1:0"],
  ["R1 F-037", "sequence.map", 'index=demo | appendpipe [stats count] | map search="search index=aux"',
    'index=demo | map search="search index=aux" | appendpipe [stats count]'],
  ["R2 F-046", "sequence.map", 'index=x | append [search index=y] | map search="search index=z"',
    'index=x | map search="search index=z" | append [search index=y]'],
  ["R1 F-066", "function.arity", "index=demo | append [search index=aux | eval missing=lower(1,2)]",
    "index=demo | append [search index=aux | eval missing=lower(host)]", "root/1:0"],
];

for (const [id, reason, bad, good, scope] of invalid) {
  test(id + " " + reason, () => {
    const failure = fails(bad, reason, scope);
    if (reason === "function.arity") {
      const error = failure.errors[0]!;
      assert.equal(error.code, "SPL020");
      assert.equal(error.start.offset, bad.indexOf(error.params!.key! + "("));
    }
    success(good);
  });
}

test("R1 F-030 / R2 F-048: join dataset and bracket are mutually exclusive right-hand sources", () => {
  for (const query of ["index=demo | join host inputlookup:catalog", "index=x | join host inputlookup:demo",
    "index=x | join host savedsearch:catalog", "index=x | join host datamodel:Demo.Items"]) {
    const r = success(query);
    assert.equal(r.ast!.commands[1]!.subsearch, null);
    assert.equal(r.ast!.commands[1]!.args[0]!.value, "host");
    assert.equal(r.warnings.some(w => w.reasonId === "subsearch.projection"), false);
    fails(query + " [search index=y]", "command.dataset");
  }
  fails("index=x | join host other:demo", "command.dataset");
});

test("R1 F-031 / R2 F-047: join infers keys, but cannot infer a missing right side", () => {
  for (const text of ["index=demo | join [search index=aux | fields host]", "index=x | join [search index=y]"]) {
    const r = success(text);
    assert.equal(r.ast!.commands[1]!.subsearch?.role, "relation");
    assert.equal(r.ast!.commands[1]!.args.length, 0);
    assert.equal(r.warnings.some(w => w.reasonId === "subsearch.projection"), false);
    fails(text.slice(0, text.indexOf("[")), "command.dataset");
  }
});

test("R1 F-113: literal key arrays stay out of the pipeline tree", () => {
  const query = '| makeresults | eval p=json_object("a",1,"b",2),q=json_delete(p,["a","b"]) | table q';
  const r = success(query);
  const stage = r.ast!.commands[1]!;
  assert.equal(stage.subsearch, null);
  assert.equal(r.warnings.some(w => w.code === "BEST010"), false);
  const q = stage.args[1]!.value as Expression;
  assert.ok(q.kind === "Assignment" && q.value.kind === "FunctionCall");
  const keys = q.value.args[1]!;
  assert.ok(keys.kind === "Literal" && keys.type === "array");
  assert.deepEqual(keys.value, ["a", "b"]);
  assert.equal(query.slice(keys.start.offset, keys.end.offset), '["a","b"]');
  fails(query.replace('["a","b"]', '["a" "b"]'), "syntax.expression");
});

test("each role is assigned before child validation, with exact parent source spans", () => {
  const inputs = [
    ["predicate", "index=x [search index=y | fields host]"],
    ["scalar", "index=x | eval n=[| makeresults | eval n=1 | return $n]"],
    ["relation", "index=x | join host [search index=y | fields host]"],
    ["rowAppend", "index=x | append [search index=y]"],
    ["colAppend", "index=x | stats count | appendcols [search index=y]"],
    ["inherit", "index=x | appendpipe [stats count]"],
    ["streamBranch", "| multisearch [search index=x] [search index=y]"],
    ["unionBranch", "| union [search index=x | stats count] [search index=y]"],
    ["template", "index=x | foreach host [eval n=<<FIELD>>]"],
  ] as const;
  for (const [role, query] of inputs) {
    const parent = success(query).ast!.commands.at(-1)!;
    const branches = parent.subsearches ?? [parent.subsearch!];
    assert.equal(parent.subsearch, branches[0]);
    for (const child of branches) {
      assert.equal(child.role, role);
      assert.equal(query[child.start.offset], "[");
      assert.equal(query[child.end.offset - 1], "]");
      assert.ok(child.pipeline!.commands.length > 0);
    }
  }
});

test("appendpipe and foreach inherit input but do not bypass validation", () => {
  fails("index=x | appendpipe [eval a=upper()]", "function.arity", "root/1:0");
  fails("index=x | foreach x [eval a=upper()]", "function.arity", "root/1:0");
  for (const mode of ["multivalue", "json_array", "auto_collections"]) {
    fails("index=x | foreach mode=" + mode + " tags [fields host]", "foreach.mode");
    success("index=x | foreach mode=" + mode + " tags [eval z=<<ITEM>>]");
  }
  success("index=x | foreach host [eval <<FIELD>>_new=<<FIELD>>]");
  fails("index=x | foreach host [stats count]", "subsearch.streaming");
});

test("deep mixed scopes retain one signature error, even when nested under the second branch", () => {
  let branch = "search index=demo | eval value=upper() | fields value";
  for (let d = 0; d < 5; d++) branch = "search index=demo | append [" + branch + "]";
  const spl = "| union [search index=a] [" + branch + "]";
  const result = fails(spl, "function.arity", "root/0:1" + "/1:0".repeat(5));
  assert.equal(result.errors[0]!.start.offset, spl.indexOf("upper()"));
  success(spl.replace("upper()", "upper(host)"));
});

test("an aggregate's eval slot is scalar, and a qualified named join remains a relation", () => {
  const r = success("index=x | stats count(eval(a=[search index=y | return $x])) AS n");
  assert.equal(r.ast!.commands[1]!.subsearch?.role, "scalar");
  const named = success("index=x | join left=L right=R where L.host=R.site datamodel:Demo.Items");
  const join = named.ast!.commands[1]!;
  assert.equal(join.args.at(-1)?.value, "datamodel:Demo.Items");
  assert.deepEqual(join.clauses.WHERE?.fields, ["L.host", "R.site"]);
});
