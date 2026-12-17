// Role: Regress Classic SPL macro binding, offline validation, depth policy and dual-source spans.
import test from "node:test";
import assert from "node:assert/strict";
import {
  expandMacros, parseMacrosConf, remapExpandedOffset, validate, type Position,
} from "../src/index.js";

function chain(length: number) {
  return parseMacrosConf(Array.from({ length }, (_, i) =>
    "[m" + i + "]\ndefinition=" + (i + 1 === length ? "1" : "`m" + (i + 1) + "`"),
  ).join("\n"));
}

test("R1 F-002: named arguments follow formal order even inside a quoted definition", () => {
  const context = { macros: parseMacrosConf('[pair(2)]\nargs=foo,bar\ndefinition=eval z="$foo$:$bar$"') };
  const q = "index=demo | `pair(bar=2,foo=1)`";
  const expansion = expandMacros(q, context);
  assert.equal(expansion.expandedSpl, 'index=demo | eval z="1:2"');
  assert.equal(expansion.expandedSpl, expandMacros("index=demo | `pair(1,2)`", context).expandedSpl);
  assert.deepEqual(expansion.diagnostics, []);
  assert.deepEqual(expansion.spanMap.filter((s) => s.argument).map((s) =>
    [s.argument!.name, q.slice(s.argument!.start, s.argument!.end)]), [["foo", "1"], ["bar", "2"]]);
  for (const bad of ["`pair(foo=1,foo=2)`", "`pair(x=1,bar=2)`", "`pair(foo=,bar=2)`"]) {
    const r = expandMacros(bad, context);
    assert.equal(r.didExpand, false);
    assert.ok(r.diagnostics.some((d) => d.code === "MAC002" && d.reasonId === "macro.binding"));
  }
});

test("R2 F-009: nested comparisons, quoted commas, escaped commas and placeholders are not re-bound", () => {
  const context = { macros: parseMacrosConf("[pair(2)]\nargs=x,y\ndefinition=a=$x$ b=$y$\n[one]\ndefinition=1") };
  const expand = (q: string) => expandMacros(q, context).expandedSpl;
  assert.equal(expand("`pair(y=2,x=1)`"), "a=1 b=2");
  assert.equal(expand('`pair(y="b,c", x=if(v=1,2,3))`'), 'a=if(v=1,2,3) b="b,c"');
  assert.equal(expand("`pair(`one`,x==2)`"), "a=1 b=x==2");
  assert.equal(expand("`pair(a\\,b,2)`"), "a=a,b b=2");
  assert.equal(expand("`pair($y$,2)`"), "a=$y$ b=2");
  assert.equal(expand('"`pair(y=2,x=1)`"'), '"`pair(y=2,x=1)`"');
  assert.equal(expand("`pair(1,x=2)`"), "`pair(1,x=2)`");
  const duplicate = { macros: parseMacrosConf("[dup(2)]\nargs=x,x\ndefinition=$x$") };
  assert.equal(expandMacros("`dup(1,2)`", duplicate).diagnostics[0]?.reasonId, "macro.binding");
});

test("R1 F-003: a syntax error touching the macro's right edge points to the real parenthesis", () => {
  const context = { macros: parseMacrosConf("[x]\ndefinition=1") };
  const q = "index=demo | eval x=`x`)";
  const result = validate(q, { context });
  assert.equal(result.is_valid, false);
  const error = result.errors.find((d) => d.expandedStart?.offset === 21)!;
  assert.equal(error.start.offset, 23);
  assert.equal(error.start.column, 24);
  assert.equal(q.slice(error.start.offset, error.end.offset), ")");
  assert.equal(validate(q.slice(0, -1), { context }).is_valid, true);
});

test("R2 F-008: start-right/end-left affinity and EOF survive shorter and longer replacements", () => {
  const context = { macros: parseMacrosConf("[v]\ndefinition=42\n[wide]\ndefinition=123456789\n[next]\ndefinition=`wide`") };
  for (const q of ["index=x | eval a=`v`+2", "index=x | eval a=`wide`+2", "index=x\r\n| eval a=`next`+2"]) {
    const exp = expandMacros(q, context);
    const at = exp.expandedSpl.indexOf("+");
    assert.equal(remapExpandedOffset(exp.spanMap, q, at).offset, q.indexOf("+"));
    assert.equal(remapExpandedOffset(exp.spanMap, q, at, true).offset, q.indexOf("+"));
    assert.equal(remapExpandedOffset(exp.spanMap, q, at - 1).offset, q.indexOf("`"));
    assert.equal(remapExpandedOffset(exp.spanMap, q, at - 1, true).offset, q.indexOf("+"));
    for (const seg of exp.spanMap.filter((s) => !s.macroId)) {
      for (let i = 0; i < seg.expandedEnd - seg.expandedStart; i++) {
        assert.equal(remapExpandedOffset(exp.spanMap, q, seg.expandedStart + i).offset, seg.origStart + i);
        assert.equal(remapExpandedOffset(exp.spanMap, q, seg.expandedStart + i + 1, true).offset, seg.origStart + i + 1);
      }
    }
  }
  const q = "`v``wide`";
  const exp = expandMacros(q, context);
  assert.equal(exp.expandedSpl, "42123456789");
  assert.equal(remapExpandedOffset(exp.spanMap, q, 2).offset, 3);
  assert.equal(remapExpandedOffset(exp.spanMap, q, 2, true).offset, 3);
  assert.equal(remapExpandedOffset(exp.spanMap, q, exp.expandedSpl.length).offset, q.length);
});

test("R1 F-004: lineage, filter, output schema, advice and fixes expose original and expanded offsets", () => {
  const context = { macros: parseMacrosConf('[b]\ndefinition=eval z=json_object("k",a)') };
  const q = 'index=demo | `b` | where z="a"';
  const r = validate(q, { context });
  const expanded = r.macroExpansion!.expandedSpl;
  assert.equal(r.ast!.commands[2]!.start.offset, expanded.indexOf("where"));
  for (const stage of [r.lineage!.stages[2]!, r.filterStages![1]!]) {
    assert.deepEqual([stage.start.offset, stage.end.offset], [19, 30]);
    assert.deepEqual([stage.expandedStart?.offset, stage.expandedEnd?.offset], [41, 52]);
  }
  const z = r.outputSchema!.fields.find((f) => f.field === "z")!;
  assert.equal(q.slice(z.start!.offset, z.end!.offset), "`b`");
  assert.ok(expanded.slice(z.expandedStart!.offset, z.expandedEnd!.offset).includes("json_object"));
  const anchor = (spl: string, p: Position) => {
    assert.ok(p.offset >= 0 && p.offset <= spl.length);
    assert.equal(p.column, p.offset - spl.lastIndexOf("\n", p.offset - 1));
  };
  for (const issue of [...r.issues, ...r.optimizations!]) {
    anchor(q, issue.start);
    anchor(q, issue.end);
    anchor(expanded, issue.expandedStart!);
    anchor(expanded, issue.expandedEnd!);
  }
  const downstream = validate(q + " | eval a=1 | eval b=a+2 | table *", { context });
  const fix = downstream.fixes!.find((item) => item.ruleCode === "BEST008")!;
  assert.equal(downstream.spl.slice(fix.startOffset, fix.endOffset), " | eval");
  assert.equal(downstream.macroExpansion!.expandedSpl.slice(fix.expandedStart!.offset, fix.expandedEnd!.offset), " | eval");
  const bare = validate(expanded);
  assert.equal(bare.lineage!.stages[2]!.start.offset, 41);
  assert.equal(bare.lineage!.stages[2]!.expandedStart, undefined);
});

test("R1 F-053: default depth 100, actual recursion, instance limit and local budgets stay distinct", () => {
  const q = "index=demo | eval z=`m0`";
  const context = { macros: chain(17) };
  const ok = validate(q, { context });
  assert.equal(ok.is_valid, true);
  assert.equal(ok.macroExpansion!.expandedSpl, "index=demo | eval z=1");
  assert.equal(ok.macroExpansion!.expansions.length, 17);
  assert.equal(expandMacros(q, { macros: chain(100) }).partial, false);
  assert.equal(expandMacros(q, { macros: chain(101) }).diagnostics[0]!.code, "MAC007");
  const local = validate(q, { context, maxMacroDepth: 3 });
  assert.equal(local.is_valid, true);
  assert.equal(local.macroExpansion!.partial, true);
  assert.ok(local.warnings.some((w) => w.code === "MAC008"));
  assert.equal(local.issues.some((d) => d.code === "MAC003"), false);
  const limited = validate(q, { context: { ...context, confLayers: { limits: { localText: "[search]\nmax_macro_depth=3" } } } });
  assert.ok(limited.errors.some((e) => e.code === "MAC007" && e.params?.value === 3));
  assert.equal(limited.errors.some((e) => e.code === "MAC003"), false);
  const cycle = expandMacros("`a`", { macros: parseMacrosConf("[a]\ndefinition=`b`\n[b]\ndefinition=`a`") });
  assert.equal(cycle.diagnostics[0]!.code, "MAC003");
  assert.equal(cycle.expansions.at(-1)!.status, "cycle");
  const siblings = expandMacros("`m0` + `m0`", { macros: chain(1) }, { instanceMaxDepth: 1 });
  assert.equal(siblings.expandedSpl, "1 + 1");
});

test("R1 F-060: ignore args on an unparameterized stanza without losing its overload", () => {
  const macros = parseMacrosConf("[n]\nargs=unused\ndefinition=eval z=1\n[n(1)]\nargs=x\ndefinition=eval z=$x$");
  assert.deepEqual(macros.n!.args, []);
  assert.deepEqual(macros["n(1)"]!.args, ["x"]);
  const r = validate("index=demo | `n`", { context: { macros } });
  assert.equal(r.macroExpansion!.expandedSpl, "index=demo | eval z=1");
  assert.deepEqual(r.errors, []);
  assert.equal(expandMacros("`n(3)`", { macros }).expandedSpl, "eval z=3");
  assert.equal(expandMacros("`n(3,4)`", { macros }).diagnostics[0]!.code, "MAC002");
});

test("R1 F-061 / R2 F-010: known validation failures use errormsg; dynamic values remain explicitly partial", () => {
  const context = { macros: parseMacrosConf([
    "[ok(1)]", "args=a", "definition=eval z=$a$", "validation=a>0", "errormsg=positive only",
    "[test(1)]", "args=x", "definition=| eval q=$x$", "validation=x>0", "errormsg=positive",
  ].join("\n")) };
  for (const [q, expected] of [["index=demo | `ok(0)`", "positive only"], ["index=x `test(0)`", "positive"]] as const) {
    const r = validate(q, { context });
    assert.equal(r.is_valid, false);
    assert.equal(r.errors.find((d) => d.code === "MAC005")!.message, expected);
    assert.equal(r.macroExpansion!.expansions[0]!.validation, "failed");
    const good = validate(q.replace("(0)", "(2)"), { context });
    assert.equal(good.is_valid, true);
    assert.equal(good.macroExpansion!.expansions[0]!.validation, "passed");
    assert.equal(good.macroExpansion!.partial, false);
    const dynamic = validate(q.replace("(0)", "(runtimeField)"), { context });
    assert.ok(dynamic.warnings.some((w) => w.code === "MAC006"));
    assert.equal(dynamic.macroExpansion!.partial, true);
    assert.equal(dynamic.macroExpansion!.expansions[0]!.validation, "partial");
    assert.equal(dynamic.errors.some((d) => d.code === "MAC005"), false);
  }
});

test("String/null, Boolean and unknown validation results are not interchangeable", () => {
  function run(validation: string) {
    const macros = parseMacrosConf("[rule(1)]\nargs=x\ndefinition=$x$\nvalidation=" + validation);
    return expandMacros("`rule(3)`", { macros });
  }
  assert.equal(run('if(x>0,null(),"wrong")').expandedSpl, "3");
  assert.equal(run('validate(x<0,"wrong")').diagnostics[0]!.message, "wrong");
  assert.equal(run("false()").diagnostics[0]!.code, "MAC005");
  assert.equal(run("true()").partial, false);
  assert.equal(run("now()>0").diagnostics[0]!.code, "MAC006");
  assert.equal(run("1").partial, true);
});

test("A finite application nested in an actual argument is not a recursive definition", () => {
  const macros = parseMacrosConf("[echo(1)]\nargs=x\ndefinition=$x$\n[recur(1)]\nargs=x\ndefinition=`recur($x$)`");
  const nested = expandMacros("`echo(`echo(`echo(2)`)`)`", { macros });
  assert.equal(nested.expandedSpl, "2");
  assert.deepEqual(nested.diagnostics, []);
  assert.equal(nested.expansions[2]!.parentId, nested.expansions[1]!.id);
  const cycle = expandMacros("`recur(2)`", { macros });
  assert.equal(cycle.diagnostics[0]!.code, "MAC003");
  assert.equal(cycle.expansions[1]!.status, "cycle");
});
