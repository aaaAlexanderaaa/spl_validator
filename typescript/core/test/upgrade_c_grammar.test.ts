// Role: Classic expression, aggregate and command-slot regressions with matched negative/positive controls.
import assert from "node:assert/strict";
import test from "node:test";
import {
  CommandParser, Lexer, createRegistry, validate, type Expression, type ValidateOptions,
} from "../src/index.js";

function accepted(spl: string, options?: ValidateOptions) {
  const r = validate(spl, options);
  assert.equal(r.is_valid, true, spl + ": " + JSON.stringify(r.errors));
  assert.ok(r.ast);
  return r.ast.commands;
}

function rejection(spl: string, reason: string) {
  const r = validate(spl);
  assert.equal(r.is_valid, false, spl);
  assert.deepEqual(r.errors.map(e => e.reasonId), [reason], spl);
  const issue = r.errors[0]!;
  assert.ok(issue.start.offset <= issue.end.offset && issue.end.offset <= spl.length);
  return issue;
}

const checks: [string, string, string, string][] = [
  ["R1 F-014", "command.required", "index=demo | eval", "index=demo | eval n=1"],
  ["R2 F-012", "command.required", "index=x | eval", "index=x | eval a=host"],
  ["R1 F-015", "expression.booleanAssignment", "index=demo | eval ok=1>0", "index=demo | eval ok=if(1>0,1,0)"],
  ["R2 F-019", "expression.booleanAssignment", "| makeresults | eval flag=(1=1)",
    '| makeresults | eval flag=json_object("ok",1=1)'],
  ["R1 F-016", "expression.predicate", "index=demo | where 5", "index=demo | where 5>0"],
  ["R2 F-020", "expression.predicate", "index=x | where 1", "index=x | where true()"],
  ["R1 F-017", "syntax.expression", "index=demo | eval z=a*", "index=demo | eval z=a*b"],
  ["R1 F-018", "syntax.expression", "index=demo | eval z=1e+", "index=demo | eval z=1e+3"],
  ["R1 F-019", "function.pairs", "index=demo | eval x=case(a=1,1,a=2)", "index=demo | eval x=case(a=1,1,a=2,2)"],
  ["R2 F-021", "function.pairs", "| makeresults | eval x=case(1=1,1,1=0)", "| makeresults | eval x=case(1=1,1)"],
  ["R1 F-020", "function.pairs", 'index=demo | eval p=json_append(json_object("a",1),"a",2,"b")',
    'index=demo | eval p=json_append(json_object("a",json_array()),"a",2)'],
  ["R1 F-021", "function.mvfilter", "index=demo | eval z=mvfilter(a=b)", "index=demo | eval z=mvfilter(a>1 AND a<4)"],
  ["R2 F-022", "function.mvfilter", "index=x | eval z=mvfilter(a>b)", "index=x | eval z=mvfilter(isnotnull(a))"],
  ["R1 F-022", "command.required", "index=demo | stats BY host", "index=demo | stats count BY host"],
  ["R1 F-023", "stats.duplicate", "index=demo | stats count BY host BY source", "index=demo | stats count BY host source"],
  ["R1 F-024", "stats.wildcard", "index=demo | stats count BY foo*", "index=demo | stats sum(foo*) AS sum_* BY host"],
  ["R2 F-031", "stats.wildcard", "index=x | stats count BY source*", "index=x | stats count BY source"],
  ["R1 F-025", "function.arity", 'index=demo | stats count(eval(lower(a,b)="x")) AS n',
    'index=demo | stats count(eval(lower(a)="x")) AS n'],
  ["R2 F-030", "function.arity", 'index=x | stats count(eval(upper()="x"))', 'index=x | stats count(eval(upper(a)="X"))'],
  ["R1 F-026", "tstats.nested", "| tstats count(eval(status=200)) BY host", "| tstats count WHERE status=200 BY host"],
  ["R2 F-032", "tstats.nested", '| tstats count(eval(host="x"))', '| tstats count WHERE host="x"'],
  ["R1 F-027", "search.inEmpty", "| tstats count WHERE host IN ()", '| tstats count WHERE host IN ("a","b")'],
  ["R2 F-027", "function.pairs", '| makeresults | eval j=json_object("a")', '| makeresults | eval j=json_object("a",1)'],
  ["R2 F-028", "function.pairs", 'index=x | eval j=json_set(_raw,"a",1,"b")', 'index=x | eval j=json_set(_raw,"a",1,"b",2)'],
  ["R1 F-043", "command.required", "| makeresults format=json", '| makeresults format=json data="[]"'],
  ["R1 F-044", "rename.wildcard", "index=demo | rename pre_* AS post", "index=demo | rename pre_* AS post_*"],
  ["R2 F-036", "rename.wildcard", "index=x | rename foo* AS bar", "index=x | rename foo* AS bar*"],
  ["R1 F-052", "rename.duplicate", "index=demo | rename host AS a, host AS b", "index=demo | rename host AS a, source AS b"],
  ["R1 F-056", "syntax.expression", '| inputlookup demo.csv WHERE color IN ("red","blue")',
    '| inputlookup demo.csv WHERE color="red" OR color="blue"'],
  ["R1 F-057", "command.required", "index=demo | lookup catalog", "index=demo | lookup catalog id AS user OUTPUT color"],
  ["R1 F-058", "command.required", "index=demo | mvexpand a b", "index=demo | mvexpand a limit=2"],
  ["R1 F-059", "option.invalid", 'index=demo | makemv delim="," tokenizer="(x)" labels', 'index=demo | makemv delim="," labels'],
  ["R1 F-062", "function.pairs", 'index=demo | eval x=validate(a>0,"ok",a=1)', 'index=demo | eval x=validate(a>0,"ok")'],
  ["R1 F-063", "option.invalid", "index=demo | streamstats window=2.5 sum(score) BY host",
    "index=demo | streamstats window=2 time_window=5m sum(score) BY host"],
  ["R1 F-064", "option.invalid", "index=demo | outputlookup output_format=bad demo.csv",
    "index=demo | outputlookup output_format=splunk_mv_csv demo.csv"],
  ["R2 F-038", "option.invalid", "index=x | outputlookup output_format=demo demo.csv",
    "index=x | outputlookup output_format=splunk_sv_csv demo.csv"],
  ["R1 F-070", "stats.wildcard", "| tstats sum(size*) AS total BY host", "| tstats sum(size) AS total WHERE host=* BY host"],
  ["R2 F-033", "stats.wildcard", "| tstats avg(foo*)", "| tstats avg(foo) WHERE foo=*"],
  ["R2 F-034", "tstats.span", "| tstats count BY _time span=5ms", "| tstats count BY _time span=5m"],
  ["R2 F-037", "command.format", 'index=x | format "("', 'index=x | format "(" "(" "AND" ")" "OR" ")"'],
  ["R1 F-127", "function.array", 'index=demo | eval x=json_extend(json_object("a",1),"a",2)',
    'index=demo | eval x=json_extend(json_object("a",json_array()),"a",json_array(2))'],
  ["R2 F-029", "function.array", '| makeresults | eval j=json_extend(json_object("a",1),"a",2)',
    '| makeresults | eval j=json_extend(json_object("a",json_array()),"a",json_array(2))'],
];

for (const [id, reason, bad, good] of checks) {
  test(id + " " + reason, () => {
    const error = rejection(bad, reason);
    if (reason === "function.arity") assert.equal(error.start.offset, bad.indexOf(String(error.params?.key)));
    if (reason === "stats.duplicate") assert.equal(error.start.offset, bad.lastIndexOf("BY"));
    accepted(good);
  });
}

test("R1 F-055: classic static JSON object example occupies a single expression slot", () => {
  const spl = '| makeresults | eval obj={"k":"v","n":"a"}';
  const evalStage = accepted(spl)[1]!;
  assert.equal(evalStage.args.length, 1);
  const assignment = evalStage.args[0]!.value as Expression;
  assert.ok(assignment.kind === "Assignment" && assignment.value.kind === "FunctionCall");
  assert.equal(assignment.value.name, "json_object");
  assert.equal(assignment.value.args.length, 4);
  assert.equal(spl.slice(assignment.value.start.offset, assignment.value.end.offset), '{"k":"v","n":"a"}');
  rejection('| makeresults | eval obj={"k":unquoted}', "syntax.expression");
});

test("R1 F-080: command slots keep dimensions and dots without changing expression grammar", () => {
  const h = accepted("index=demo | bin span=1h _time")[1]!;
  const m = accepted("index=demo | bin span=1m _time")[1]!;
  assert.equal(h.options.span, "1h");
  assert.equal(m.options.span, "1m");
  assert.notEqual(h.options.span, m.options.span);
  const slot = accepted("index=demo | bin span=5ms data.when AS grouped.time")[1]!;
  assert.equal(slot.args[0]!.value, "data.when");
  assert.equal(slot.options.alias, "grouped.time");
  rejection("index=demo | bin span=1h", "bin.target");
});

test("R1 F-158: aggregate validation uses the same per-call registry at all depths", () => {
  const registry = createRegistry({
    customPacks: [{ name: "demo", functions: {
      demoavg: { name: "demoavg", category: "statistical", min_args: 1, max_args: 1,
        context: "stats", syntax: "demoavg(field)" },
    } }],
  });
  const spl = "index=demo | stats demoavg(size) AS n";
  assert.equal(accepted(spl, { registry })[1]!.aggregations[0]!.agg_field, "size");
  accepted("index=demo | append [search index=aux | stats demoavg(size) AS n]", { registry });
  const parser = new CommandParser(new Lexer("demoavg(size) AS n BY host").tokenize(), registry);
  assert.deepEqual(parser.parseStatsArgs()[2], []);
  assert.deepEqual(parser.parseByClause()?.fields, ["host"]);
  assert.equal(validate("index=demo | stats demoavg()", { registry }).errors[0]?.code, "SPL020");
  rejection(spl, "function.unknown");
});

test("R1 F-161: sync at the second pipe, keeping all following stages", () => {
  const spl = "index=demo | eval x=1 | | stats count | table count";
  const r = validate(spl);
  assert.deepEqual(r.errors.map(e => e.code), ["SPL006"]);
  assert.deepEqual(r.ast?.commands.map(c => c.name), ["search", "eval", "stats", "table"]);
  assert.equal(r.warnings.some(w => w.code === "FLD001"), false);
  accepted(spl.replace("| |", "|"));
});

test("empty where, assignment, group and identifier slots are not no-ops", () => {
  rejection("index=x | where", "command.required");
  rejection("index=x | where x=", "where.missingOperand");
  rejection("index=x | bin", "bin.target");
  rejection("index=x | stats count BY", "stats.group");
  rejection("index=x | stats count BY data.*", "stats.wildcard");
  rejection("index=x | eval z=.2e-", "syntax.expression");
  accepted("index=x | stats count as where by by, output");
});

test("infix IN uses the same bare-field semantics as in() and preserves quoted strings", () => {
  const values = ["a IN (x,y)", "in(a,x,y)", 'a IN ("x","y")'];
  const args = values.map(expr => {
    const node = accepted("index=demo | where " + expr)[1]!.args[0]!.value as Expression;
    assert.ok(node.kind === "FunctionCall" && node.name === "in");
    return node.args.map(a => a.kind);
  });
  assert.deepEqual(args[0], ["FieldRef", "FieldRef", "FieldRef"]);
  assert.deepEqual(args[0], args[1]);
  assert.deepEqual(args[2], ["FieldRef", "Literal", "Literal"]);
  rejection("index=x | where x IN ()", "function.arity");
});

test("command options retain diagnostic spans even when a keyword also names a field", () => {
  const query = "| tstats count WHERE by IN (1,2) BY _time span=5ms";
  const issue = rejection(query, "tstats.span");
  assert.equal(query.slice(issue.start.offset, issue.end.offset), "span=5ms");
  const valid = accepted(query.replace("5ms", "5s"))[0]!;
  assert.deepEqual(valid.clauses.BY?.fields, ["_time"]);
  assert.equal(valid.options.span, "5s");
  assert.equal(valid.predicate?.kind, "in_list");
});

test("dashboard filters and escaped pipes remain in a single lexical atom", () => {
  for (const atom of ["prefix$owner|s$", "a\\|b"]) {
    const spl = "index=x value=" + atom + " | stats count";
    const tokens = new Lexer(spl).tokenize();
    assert.deepEqual(tokens.filter(t => t.type === "PIPE").map(t => t.start.offset), [spl.lastIndexOf("|")]);
    assert.ok(tokens.some(t => t.value === atom));
    assert.equal(accepted(spl).length, 2);
  }
});

test("quoted lookup columns named output are not new clauses", () => {
  const a = accepted('index=x | lookup demo.csv "output" AS host OUTPUT color')[1]!;
  assert.equal(a.args[1]!.quote, '"');
  accepted('index=x | lookup demo.csv host OUTPUT "output"');
  rejection("index=x | lookup demo.csv host OUTPUT", "command.required");
  rejection("index=x | lookup demo.csv host AS", "command.required");
});
