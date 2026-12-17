// Role: Pin classic search grammar and the shared projection used for lineage and filters.
import assert from "node:assert/strict";
import { test } from "node:test";
import { validate, type ValidationResult } from "../src/index.js";

function accepted(spl: string) {
  const result = validate(spl);
  assert.deepEqual(result.errors, []);
  assert.equal(result.is_valid, true);
  return result;
}
const root = (r: ValidationResult) => r.filterStages!.at(-1)!.root;

for (const [id, spl, field] of [
  ["R1 F-008", "format!=\"json\"", "format"],
  ["R2 F-013", "format!=\"json\"", "format"],
  ["R2 F-055", "search=\"ok\"", "search"],
]) {
  test(id + " implicit search accepts command-named fields", () => {
    const r = accepted(spl);
    assert.equal(r.ast!.commands[0].name, "search");
    assert.deepEqual(r.lineage!.stages[0].reads, [field]);
    assert.equal(root(r).field, field);
    assert.equal(root(r).kind, "predicate");
    assert.equal(validate(field + "=").is_valid, false);
  });
}

for (const [id, spl, field] of [
  ["R1 F-009", "index=demo NOT status IN (40*,500)", "status"],
  ["R2 F-014", "index=x error_code IN (40*,500)", "error_code"],
]) {
  test(id + " numeric wildcard remains one IN value", () => {
    const r = accepted(spl);
    const node = root(r).children![1];
    assert.equal(node.kind, spl.includes("NOT") ? "not" : "in_list");
    const list = node.kind === "not" ? node.children![0] : node;
    assert.deepEqual(list.values, ["40*", "500"]);
    assert.equal(list.field, field);
    assert.ok(!validate(spl.replace("40*,500", "")).is_valid);
  });
}

for (const [id, spl, reason, fixed, anchor] of [
  ["R1 F-010", "index=demo output IN ()", "inEmpty", "index=demo output IN (1)", "()"],
  ["R1 F-011", "index=demo | search size>", "missingValue", "index=demo | search size>0", ""],
  ["R1 F-012", "index=demo OR", "missingOperand", "index=demo OR status=200", "OR"],
  ["R1 F-065", "index=demo | search status IN (\"a\" \"b\")", "inSeparator", 'index=demo | search status IN ("a","b")', '"b"'],
  ["R1 F-069", "index=demo AND (host=red", "unclosedGroup", "index=demo AND (host=red)", "("],
  ["R2 F-015", "index=x | search host=", "missingValue", 'index=x | search host=""', ""],
  ["R2 F-016", "index=x AND", "missingOperand", "index=x AND status=200", "AND"],
  ["R2 F-017", "index=x | search (a=1 OR b=2", "unclosedGroup", "index=x | search (a=1 OR b=2)", "("],
  ["R2 F-018", "index=x earliest=-15zz latest=now", "invalidTime", "index=x earliest=-15m latest=now", "-15zz"],
]) {
  test(id + " search." + reason + " with exact source anchor", () => {
    const r = validate(spl);
    assert.equal(r.is_valid, false);
    assert.deepEqual(r.errors.map(e => e.code), ["SPL011"]);
    const { reasonId, start, end } = r.errors[0];
    assert.equal(reasonId, "search." + reason);
    assert.equal(spl.slice(start.offset, end.offset), anchor);
    if (!anchor) assert.equal(start.offset, spl.length);
    accepted(fixed);
  });
}

for (const [id, spl] of [["R1 F-013", "index=demo |"], ["R2 F-011", "index=x |"]]) {
  test(id + " submission error vs explicitly incomplete live input", () => {
    const r = validate(spl);
    assert.equal(r.is_valid, false);
    assert.deepEqual(r.errors.map(e => e.code), ["SPL006"]);
    assert.equal(r.errors[0].start.offset, spl.length - 1);
    assert.equal(r.errors[0].end.offset, spl.length);
    const live = validate(spl, { liveEditing: true });
    assert.equal(live.incomplete, true);
    assert.deepEqual(live.errors, []);
    assert.ok(!validate(spl + " | stats count", { liveEditing: true }).is_valid);
    assert.ok(!accepted(spl + " stats count").incomplete);
  });
}

for (const [id, spl, offset] of [["R1 F-054", "index=demo | where a=1", 19], ["R2 F-007", "index=x | where host=\"a\"", 16]] as const) {
  test(id + " where starts at the first expression token", () => {
    const r = accepted(spl);
    const { start, end } = root(r);
    assert.deepEqual(start, { offset, line: 1, column: offset + 1 });
    assert.equal(end?.offset, spl.length);
    assert.notEqual(start?.offset, r.filterStages!.at(-1)!.start.offset);
  });
}

for (const [id, spl, order] of [
  ["R1 F-075", "index=demo | where a=1 OR b=2 XOR c=3", ["or", "predicate"]],
  ["R2 F-054", "index=x | where a=1 XOR b=2 OR c=3", ["predicate", "or"]],
] as const) {
  test(id + " where XOR binds below OR", () => {
    const node = root(accepted(spl));
    assert.equal(node.kind, "xor");
    assert.deepEqual(node.children!.map(n => n.kind), order);
    assert.equal(root(accepted(spl.replace("XOR", "AND"))).kind, "or");
  });
}

test("Search binds OR above AND while where uses AND above OR", () => {
  const fields = "a=1 OR b=2 AND NOT c=3";
  const search = root(accepted(fields));
  const where = root(accepted("index=x | where " + fields));
  assert.deepEqual(search.children!.map(n => n.kind), ["or", "not"]);
  assert.deepEqual(where.children!.map(n => n.kind), ["predicate", "and"]);
});

test("R1 F-076 IN contains expression arguments in where, not search literals", () => {
  for (const spl of ["index=demo | where a IN (x,y)", "index=demo | where in(a,x,y)"]) {
    const r = accepted(spl);
    assert.deepEqual(r.lineage!.stages[1].reads, ["a", "x", "y"]);
    assert.deepEqual(r.filterStages!.at(-1)!.fieldsReferenced, ["a", "x", "y"]);
  }
  assert.deepEqual(accepted('index=x | where a IN ("x","y")').lineage!.stages[1].reads, ["a"]);
});

for (const [id, spl, values, reads] of [
  ["R1 F-077", "index=demo name=CASE(Blue) TERM(a.b)", ["CASE(Blue)", "TERM(a.b)"], ["index", "name"]],
  ["R2 F-057", "index=x TERM(alpha.beta) CASE(AbC)", ["TERM(alpha.beta)", "CASE(AbC)"], ["index"]],
  ["R1 F-079", "index=demo earliest=@d-2h latest=@d", ["@d-2h", "@d"], ["index"]],
  ["R1 F-078", "index=demo addr=192.0.2.0/24", ["192.0.2.0/24"], ["index", "addr"]],
  ["R2 F-056", "index=x ip=192.0.2.0/24", ["192.0.2.0/24"], ["index", "ip"]],
] as const) {
  test(id + " search keeps complete terms, networks and time modifiers", () => {
    const r = accepted(spl);
    for (const tree of [r.ast!.commands[0].predicate!, root(r)]) {
      assert.deepEqual(tree.children!.slice(1).map(n => n.value), values);
    }
    assert.deepEqual(r.lineage!.stages[0].reads, reads);
    assert.deepEqual(r.filterStages![0].fieldsReferenced.slice().sort(), [...reads].sort());
  });
}

test("R1 F-125 scalar return contributes a single static value to the outer IN", () => {
  const r = accepted("index=demo | search status IN ([| makeresults | eval n=200 | return $n],201)");
  assert.deepEqual(root(r).values, ["200", "201"]);
  assert.equal(r.ast!.commands.at(-1)!.subsearch?.role, "scalar");
  assert.ok(!r.warnings.some(w => w.code === "SPL056"));
  assert.equal(validate("index=demo | search status IN ([| makeresults | eval n=200 | return $n],201)".replace("n=200", "n=")).is_valid, false);
});

test("R2 F-059 dynamic scalar IN is explicitly partial without inventing list syntax", () => {
  const r = accepted("index=x host IN ([| inputlookup demo.csv | return $host])");
  assert.equal(r.ast!.commands[0].subsearch?.role, "scalar");
  assert.ok(root(r).children![1].partial);
  assert.ok(r.warnings.some(w => w.reasonId === "search.dynamicList"));
  assert.ok(!accepted("index=x host IN (alpha,beta)").warnings.some(w => w.code === "SPL056"));
});

test("Repeated unresolved calls preserve unique expanded positions after a shorter expansion", () => {
  const spl = "`generated_search` | `missing` | `missing`";
  const r = validate(spl, { context: { macros: {
    generated_search: { name: "generated_search", args: [], definition: "index=x" },
  } } });
  const issues = r.warnings.filter(w => w.code === "MAC001");
  assert.deepEqual(issues.map(w => w.start.offset), [spl.indexOf("`missing`"), spl.lastIndexOf("`missing`")]);
  const expanded = r.macroExpansion!.expandedSpl;
  assert.deepEqual(issues.map(w => w.expandedStart?.offset), [expanded.indexOf("`missing`"), expanded.lastIndexOf("`missing`")]);
  for (const issue of issues) assert.equal(expanded.slice(issue.expandedStart!.offset, issue.expandedEnd!.offset), "`missing`");
});

test("Regex uses typed operator and field slots, never the contents of the pattern", () => {
  for (const [body, field, operator] of [
    ['"a!=b"', "_raw", "="], ['dns.name="a!=b"', "dns.name", "="], ['host!="x"', "host", "!="],
  ]) {
    const r = accepted("index=x | regex " + body);
    assert.equal(root(r).operator, operator);
    assert.equal(root(r).field, field);
    assert.deepEqual(r.filterStages![1].fieldsReferenced, r.lineage!.stages[1].reads);
  }
});

test("Dedup grouping, count and sort references are distinct typed slots", () => {
  const r = accepted("index=x | dedup 2 host sortby -_time");
  const stage = r.filterStages![1];
  assert.deepEqual(stage.fieldsReferenced, ["host", "_time"]);
  assert.deepEqual(stage.fieldsReferenced, r.lineage!.stages[1].reads);
  assert.equal(stage.root.value, "host");
  assert.match(stage.keepSummaryEn, /up to 2/);
  assert.doesNotMatch(stage.keepSummaryEn, /sortby|_time/);
});
