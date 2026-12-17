// Role: Check source fidelity across Unicode, comments, multiline payloads and document-level wrappers.
import test from "node:test";
import assert from "node:assert/strict";
import {
  applyFixes, buildValidationJsonDict, parseMacrosConf, validate, type Expression, type ValidationResult,
} from "../src/index.js";
import { sourceTokens } from "../src/fidelity.js";

function intact(spl: string, names: string[]): ValidationResult {
  const r = validate(spl);
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.ast?.commands.map((c) => c.name), names);
  assert.equal(r._lexSpl?.length, spl.length);
  for (const nl of spl.matchAll(/[\n\r]/g)) assert.equal(r._lexSpl?.[nl.index!], nl[0]);
  return r;
}

test("R1 F-001: a supplementary character in a comment cannot consume the adjacent pipe", () => {
  const q = "index=demo ```😀```| stats count";
  const r = intact(q, ["search", "stats"]);
  assert.equal(r._lexSpl![q.indexOf("|")], "|");
  assert.equal(r.ast!.commands[1]!.start.offset, q.indexOf("stats"));
  assert.equal(r.fixes?.some((edit) => edit.ruleCode === "SPL012"), false);
  assert.equal(applyFixes(q, r.fixes!, { onlySafe: true }).fixedSpl, q);
  const bad = validate("index=demo ```😀| stats count");
  assert.equal(bad.is_valid, false);
  assert.ok(bad.errors.some((e) => e.reasonId === "source.unclosedComment" && e.start.offset === 11));
});

test("R2 F-004: an earlier emoji cannot shift a later comment or table command", () => {
  const q = 'index=x | eval s="💡" ```ok``` | table s';
  const r = intact(q, ["search", "eval", "table"]);
  assert.equal(r._lexSpl, q.replace("```ok```", "        "));
  assert.equal(r.lineage!.stages[2]!.start.offset, q.indexOf("table"));
  const literal = 'index=x | eval s="💡 ```ok``` |" | table s';
  assert.equal(intact(literal, ["search", "eval", "table"])._lexSpl, literal);
});

test("R1 F-067: only the real outer arity error is reported, on the second source line", () => {
  const q = 'index=demo | map search="search index=aux\n| stats count" | eval z=lower(1,2)';
  const r = validate(q);
  assert.deepEqual(r.errors.map((e) => e.code), ["SPL020"]);
  const error = r.errors[0]!;
  assert.deepEqual(error.start, { offset: q.indexOf("lower"), line: 2, column: 25 });
  assert.equal(q.slice(error.start.offset, error.end.offset), "lower(1,2)");
  assert.ok(r.warnings.some((w) => w.code === "SPL054"));
  intact(q.replace("lower(1,2)", 'lower("ok")'), ["search", "map", "eval"]);
});

test("R1 F-068: escaped inner quotes and an emoji do not trigger quote repair", () => {
  const q = 'index=demo | map search="search index=aux label=\\"😀\\"" | stats count';
  const r = intact(q, ["search", "map", "stats"]);
  assert.equal(r._lexSpl![q.lastIndexOf('"')], '"');
  assert.equal(r.fixes!.some((f) => f.ruleCode === "SPL004"), false);
  const broken = q.slice(0, q.lastIndexOf('"'));
  const bad = validate(broken);
  assert.ok(bad.errors.some((e) => e.code === "SPL004"));
  assert.ok(bad.fixes!.some((e) => e.ruleCode === "SPL004" && !e.safe));
  assert.equal(applyFixes(broken, bad.fixes!, { onlySafe: true }).fixedSpl, broken);
});

test("R2 F-005: a real map payload keeps both quotes regardless of earlier UTF-16 width", () => {
  const q = '| makeresults | eval s="💡" | map search="search index=y"';
  const r = intact(q, ["makeresults", "eval", "map"]);
  const warning = r.warnings.find((w) => w.code === "SPL054")!;
  assert.equal(q.slice(warning.start.offset, warning.end.offset), "search index=y");
  assert.equal(r._lexSpl, q.replace("search index=y", " ".repeat("search index=y".length)));
  const nonMap = q.replace("map search", "eval search");
  assert.equal(intact(nonMap, ["makeresults", "eval", "eval"])._lexSpl, nonMap);
});

test("R2 F-006: preserve LF and CRLF in multiline map values and inline comments", () => {
  for (const nl of ["\n", "\r\n"]) {
    const q = 'index=x | map search="search index=y' + nl + '| fields host" | where host="a"';
    const r = intact(q, ["search", "map", "where"]);
    const start = r.ast!.commands[2]!.start;
    assert.deepEqual(start, { offset: q.indexOf("where"), line: 2, column: 18 });
    assert.deepEqual(r.filterStages!.at(-1)!.start, start);
    const comment = "index=x ```a" + nl + '💡``` | where host="a"';
    const stage = intact(comment, ["search", "where"]).lineage!.stages[1]!;
    assert.equal(stage.start.line, 2);
    assert.equal(stage.start.offset, comment.indexOf("where"));
    assert.equal(r.ast!.commands.some((c) => c.name === "fields"), false);
  }
});

test("R1 F-072 / R2 F-058: quoted map text cannot claim a later assignment", () => {
  for (const [q, expected] of [
    ['index=demo | eval a="| map", search="blue"', "blue"],
    ['index=x | eval msg="| map",search="q"', "q"],
  ]) {
    const r = intact(q!, ["search", "eval"]);
    assert.equal(r._lexSpl, q);
    assert.equal(r.warnings.some((w) => w.code === "SPL054"), false);
    const assignment = r.ast!.commands[1]!.args[1]!.value as Expression;
    assert.ok(assignment.kind === "Assignment" && assignment.value.kind === "Literal");
    assert.equal(assignment.value.value, expected);
    const real = validate(q!.replace(/,\s*search=/, " | map search="));
    assert.ok(real.warnings.some((w) => w.code === "SPL054"));
    assert.notEqual(real._lexSpl, real.spl);
  }
});

test("R1 F-073 / R2 F-060: recognize document wrappers before expanding their inner macros", () => {
  const context = { macros: parseMacrosConf("[n]\ndefinition=eval z=1\n[scope]\ndefinition=index=demo\\\n| eval flag=1") };
  for (const inner of ["index=demo | `n`", "`scope`"]) {
    const q = "```spl\n" + inner + "\n```";
    const wrapped = validate(q, { context });
    const bare = validate(inner, { context });
    assert.deepEqual(wrapped.errors, []);
    assert.equal(wrapped.macroExpansion!.didExpand, true);
    assert.equal(wrapped.macroExpansion!.expandedSpl, "```spl\n" + bare.macroExpansion!.expandedSpl + "\n```");
    assert.deepEqual(wrapped.ast!.commands.map((c) => c.name), ["search", "eval"]);
    assert.equal(wrapped.lineage!.stages[1]!.start.offset, q.indexOf("`", 7));
    assert.ok(wrapped.warnings.some((w) => w.code === "SPL052" && w.reasonId === "source.editorFence"));
    assert.equal(bare.warnings.some((w) => w.code === "SPL052"), false);
    assert.equal(applyFixes(q, wrapped.fixes!, { onlySafe: true }).fixedSpl, q);
  }
  const commented = validate("index=demo ``` `n` ``` | stats count", { context });
  assert.equal(commented.macroExpansion!.didExpand, false);
  assert.equal(commented.warnings.some((w) => w.code === "SPL052"), false);
});

test("R1 F-159: wrapper-relative comments bind to the same filter as the bare source", () => {
  const body = 'index=demo ```note``` | where tag="x"';
  const wrapped = "```spl\n" + body + "\n```";
  for (const spl of [body, wrapped]) {
    const result = intact(spl, ["search", "where"]);
    assert.equal(result.filterStages![1]!.comment, "note");
    assert.equal(result.filterStages![1]!.start.offset, spl.indexOf("where"));
    assert.equal(result.filterStages![0]!.comment, undefined);
  }
  assert.equal(validate(body.replace("```note```", "")).filterStages![1]!.comment, undefined);
});

test("R1 F-160: leading generator risk survives the default JSON filter and differs from a wrapper", () => {
  const q = "```note``` | tstats count BY host";
  const result = validate(q);
  const risks = buildValidationJsonDict(result).warnings as { code: string; reasonId: string }[];
  assert.ok(risks.some((w) => w.code === "SPL052" && w.reasonId === "source.leadingComment"));
  const warning = result.warnings.find((w) => w.reasonId === "source.leadingComment")!;
  assert.equal(q.slice(warning.start.offset, warning.end.offset), "```note```");
  assert.equal(result.fixes!.some((e) => e.ruleCode === "SPL052"), false);
  const wrapper = validate("```spl\n| tstats count BY host\n```");
  assert.ok(wrapper.warnings.some((w) => w.reasonId === "source.editorFence"));
  assert.equal(wrapper.warnings.some((w) => w.reasonId === "source.leadingComment"), false);
  assert.equal(validate("| tstats count ```note``` BY host").warnings.some((w) => w.code === "SPL052"), false);
});

test("Lossless source tokens round-trip every code unit, including escaped delimiters", () => {
  const source = 'index=$scope|s$ \r\n ```😀``` | eval k="a\\"|b", x=`f("a,b",`g`)`';
  const tokens = [...sourceTokens(source)];
  assert.equal(tokens.map((t) => source.slice(t.start, t.end)).join(""), source);
  assert.deepEqual(tokens.filter((t) => t.kind === "macro").map((t) => source.slice(t.start, t.end)), ['`f("a,b",`g`)`']);
  assert.equal(tokens.filter((t) => t.kind === "symbol" && source[t.start] === "|").length, 1);
});

test("A command-named search field never turns a later search value opaque", () => {
  for (const q of ['map=demo search="blue"', 'map.value=demo search="blue"', 'map IN (a,b) search="blue"']) {
    const result = intact(q, ["search"]);
    assert.equal(result._lexSpl, q);
    assert.equal(result.warnings.some((w) => w.code === "SPL054"), false);
  }
  const map = intact('index=x | map maxsearches=1 search = "search index=y"', ["search", "map"]);
  assert.ok(map.warnings.some((w) => w.code === "SPL054"));
});
