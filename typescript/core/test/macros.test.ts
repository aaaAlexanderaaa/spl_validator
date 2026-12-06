// Role: Tests for ProjectContext parsers, nested/parameterized macro expansion, cycle/arity guards, span remapping, and lookup headers.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  validate,
  expandMacros,
  parseMacrosConf,
  parseCsvHeader,
  mergeProjectContexts,
  buildValidationJsonDict,
} from "../src/index.js";

const SAMPLE_MACROS_CONF = `
# Core security macros
[sysmon]
definition = index=windows sourcetype="XmlWinEventLog:Microsoft-Windows-Sysmon/Operational"

[security_content_ctime(1)]
args = field
definition = convert timeformat="%Y-%m-%dT%H:%M:%S" ctime($field$)

[filter_and_agg(2)]
args = src, threshold
definition = \`sysmon\` EventCode=1 \
| stats count BY $src$ \
| where count > $threshold$

[bad_inner]
definition = | eval x = dc(host)

[cycle_a]
definition = \`cycle_b\`

[cycle_b]
definition = \`cycle_a\`

[dyn_eval]
definition = "index=" . "main"
iseval = true
`;

describe("ProjectContext parsers", () => {
  it("parses macros.conf stanzas including multiline continuations, args, and iseval", () => {
    const macros = parseMacrosConf(SAMPLE_MACROS_CONF, "macros.conf");
    assert.ok(macros["sysmon"]);
    assert.ok(macros["security_content_ctime(1)"]);
    assert.deepEqual(macros["security_content_ctime(1)"]!.args, ["field"]);
    assert.ok(macros["filter_and_agg(2)"]!.definition.includes("| where count > $threshold$"));
    assert.equal(macros["dyn_eval"]!.iseval, true);
  });

  it("parses CSV lookup headers only (with quotes and BOM)", () => {
    const csv = '\uFEFF"user","email,primary",department\nalice,a@example.com,sec\n';
    const schema = parseCsvHeader(csv, "users.csv");
    assert.deepEqual(schema.fields, ["user", "email,primary", "department"]);
  });
});

describe("real backtick macro expansion & source-span remapping", () => {
  const macros = parseMacrosConf(SAMPLE_MACROS_CONF, "macros.conf");

  it("expands nested and parameterized macros and validates expanded SPL cleanly", () => {
    const spl = "`filter_and_agg(Image, 10)` | `security_content_ctime(_time)`";
    const res = validate(spl, { strict: true, context: { macros } });
    assert.equal(
      res.errors.length,
      0,
      `Unexpected errors: ${res.errors.map((e) => `${e.code}: ${e.message}`).join("; ")}`,
    );
    assert.ok(res.macroExpansion?.didExpand);
    assert.ok(res.macroExpansion?.expandedSpl.includes("index=windows"));
    assert.ok(res.macroExpansion?.expandedSpl.includes("| where count > 10"));
    assert.ok(res.macroExpansion?.expandedSpl.includes("ctime(_time)"));
    // Nested expansion records include both parent filter_and_agg and child sysmon
    assert.ok(res.macroExpansion!.expansions.some((e) => e.macroName === "sysmon" && e.depth === 1));
  });

  it("remaps errors inside expanded macro back to original call site line and column", () => {
    const spl = "index=web\n| stats count BY host\n`bad_inner`\n| head 10";
    const res = validate(spl, { strict: true, context: { macros } });
    const ctxErr = res.errors.find((e) => e.code === "SPL021");
    assert.ok(ctxErr, "Expected SPL021 from dc() inside eval");
    assert.equal(ctxErr.start.line, 3, "Error inside expanded macro must map back to original line 3");
    assert.equal(ctxErr.start.column, 1);
    assert.ok(ctxErr.expandedStart, "Should preserve expandedStart for side-by-side highlight");
  });

  it("detects recursive cycles (MAC003) without infinite recursion", () => {
    const res = validate("`cycle_a` | stats count", { context: { macros } });
    assert.ok(res.errors.some((e) => e.code === "MAC003"));
  });

  it("detects argument count mismatch (MAC002) and undefined macros (MAC001)", () => {
    const arityRes = validate("index=web | `security_content_ctime(a, b)`", { context: { macros } });
    assert.ok(arityRes.errors.some((e) => e.code === "MAC002"));

    const undefWarn = validate("`nonexistent_macro` | stats count", { context: { macros } });
    assert.ok(undefWarn.warnings.some((w) => w.code === "MAC001"));
    assert.equal(undefWarn.errors.length, 0);

    const undefStrict = validate("`nonexistent_macro` | stats count", {
      context: { macros },
      strictMacros: true,
    });
    assert.ok(undefStrict.errors.some((e) => e.code === "MAC001"));
  });

  it("does not expand backticks inside double-quoted strings and warns on iseval macros", () => {
    const quoted = 'index=web msg="`sysmon` literal" | stats count';
    const exp = expandMacros(quoted, { macros });
    assert.equal(exp.didExpand, false);
    assert.equal(exp.expandedSpl, quoted);

    const evalMac = validate("`dyn_eval` | stats count", { context: { macros } });
    assert.ok(evalMac.warnings.some((w) => w.code === "MAC004"));
  });

  it("validates lookup columns against CSV header context (LKP001) and preserves JSON contract", () => {
    const users = parseCsvHeader("user,email,dept\n", "users.csv");
    const ctx = mergeProjectContexts({ macros }, { lookups: { users } });
    const badLkp = validate("index=web | lookup users user OUTPUT nonexistent_col AS x", {
      context: ctx,
    });
    assert.ok(badLkp.warnings.some((w) => w.code === "LKP001"));

    const okLkp = validate("`sysmon` | lookup users user OUTPUT email AS user_email", { context: ctx });
    assert.equal(okLkp.warnings.filter((w) => w.code === "LKP001").length, 0);

    const json = buildValidationJsonDict(okLkp, okLkp.ast, { warningGroups: "all" });
    assert.equal(json.valid, true);
    assert.ok(json.macro_expansion);
  });
});
