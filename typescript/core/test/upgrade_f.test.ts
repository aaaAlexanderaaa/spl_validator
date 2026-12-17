// Role: End-to-end classic SPL diagnostic identity, bilingual rendering and advice regression cases.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  analyzeOptimizations, buildValidationJsonDict, groupDiagnosticsByRootCause, groupWarnings,
  parseWarningGroups, presentDiagnostic, validate, warningGroup,
  type DiagnosticGroup, type ValidationResult,
} from "../src/index.js";

function cards(r: ValidationResult, reason: string): DiagnosticGroup[] {
  assert.ok(r.diagnostics, "the validate entry point must publish canonical cards");
  return r.diagnostics.filter(({ root }) => root.reasonId === reason);
}

function one(r: ValidationResult, reason: string, codes: string[] = []): DiagnosticGroup {
  const matches = cards(r, reason);
  assert.equal(matches.length, 1, reason);
  const g = matches[0]!;
  for (const code of codes) assert.ok(g.codes?.includes(code), code);
  return g;
}

function motion(spl: string, expected: boolean) {
  const result = validate(spl);
  assert.equal(result.is_valid, true, JSON.stringify(result.errors));
  assert.equal(result.issues.some((d) => d.code === "BEST009"), expected);
  assert.equal(result.optimizations?.some((o) => o.id === "OPT_EARLY_REX"), expected);
  assert.equal(cards(result, "extraction.early").length, expected ? 1 : 0);
  if (expected) {
    const g = one(result, "extraction.early", ["BEST009", "OPT_EARLY_REX"]);
    assert.equal(g.root.params?.filterStageIndex, result.ast!.commands.length - 1);
  }
}

test("R1 F-103: distinguish internal MV fields from normal event fields", () => {
  for (const [cmd, field] of [["mvexpand", "_raw"], ["makemv", "_time"]]) {
    const r = validate(`index=demo | ${cmd} ${field}`);
    const g = one(r, "mv.internalField");
    assert.equal(g.root.params?.field, field);
    assert.equal(g.root.severity, "warning");
    assert.equal(cards(validate(`index=demo | ${cmd} labels`), "mv.internalField").length, 0);
  }
});

test("R1 F-126: where list * is literal; search IN can still use wildcards", () => {
  for (const clause of ['where status IN ("40*","50*")', 'where NOT in(status,"40*","50*")']) {
    const r = validate("index=demo | " + clause);
    assert.ok(r.is_valid);
    assert.match(one(r, "where.literalWildcard", ["SEM-IN"]).root.title, /字面/);
  }
  for (const clause of ['search status IN ("40*","50*")', 'where status IN ("400","500")']) {
    const r = validate("index=demo | " + clause);
    assert.ok(r.is_valid);
    assert.equal(cards(r, "where.literalWildcard").length, 0);
  }
});

test("R1 F-129 / R2 F-111: rex sed is an in-place write for search and where", () => {
  motion('index=demo | rex field=host mode=sed "s/red/blue/g" | where host="blue"', false);
  motion('index=x | rex field=host mode=sed "s/a/b/g" | search host=b', false);
  motion('index=x | rex field=host mode=sed "s/a/b/g" | search source=b', true);
});

test("R1 F-130 / R2 F-112: aliases and offset fields block movement; unrelated input does not", () => {
  motion('index=demo | rex "(?<c>red)" | eval flag=c | where flag="red"', false);
  motion('index=x | rex field=host "(?<a>x)" | eval b=a | search b=x', false);
  motion('index=x | rex "(?<a>x)" offset_field=pos | where isnotnull(pos)', false);
  motion('index=x | rex "(?<a>x)" | regex a="x"', false);
  motion('index=x | rex "(?<a>x)" | regex host="x"', true);
  motion('index=x | rex "(?<a>x)" | eval b=a | search source=x', true);
  motion('index=x | rex "(?<a>x)" | eval b=a, c=b | where c="x"', false);
  motion('index=x | rex "(?<a>x)" | eval b=1 | search b=1', false);
  for (const barrier of ["sort 0 host", "head 1", "stats count BY host", "demo_custom"]) {
    motion(`index=x | rex "(?<a>x)" | ${barrier} | search host=x`, false);
  }
});

test("R1 F-131: mvexpand batch pressure and safe movement are different claims", () => {
  for (const [step, expected] of [
    ['where labels="red"', false], ['eval tag=labels | search tag=red', false],
    ["search host=red", true], ["sort 0 host | search host=red", false],
  ] as const) {
    const r = validate("index=demo | mvexpand labels | " + step);
    assert.ok(r.is_valid);
    const risk = one(r, "limit.mvexpand", ["BEST013", "LIMMVE"]);
    assert.doesNotMatch(risk.root.suggestion!, /提前|前移/);
    assert.equal(r.optimizations?.some((o) => o.id === "OPT_EARLY_MVEXPAND"), expected);
  }
});

test("R1 F-132 / R2 F-114: consecutive eval uses one review card for the exact range", () => {
  for (const source of ["demo", "x"]) {
    const spl = `index=${source} | eval a=1 | eval b=2 | eval c=3`;
    const r = validate(spl);
    const g = one(r, "eval.merge", ["BEST008", "OPT_MERGE_EVAL_CHAIN"]);
    assert.equal(g.root.params?.count, 3);
    assert.equal(spl.slice(g.root.start.offset, g.root.end.offset), "eval a=1 | eval b=2 | eval c=3");
    assert.doesNotMatch(g.root.problem, /提速|调度/);
    assert.ok(g.fixIds?.length);
    assert.deepEqual(g.fixIds, r.fixes?.filter((f) => f.ruleCode === "BEST008").map((f) => f.id));
    assert.equal(cards(validate(`index=${source} | eval a=1, b=2, c=3`), "eval.merge").length, 0);
  }
});

test("R1 F-133 / R2 F-113: wildcard advice is per complete token, not one per command", () => {
  for (const [source, target] of [["demo", "*blue*"], ["x", "*demo*"]]) {
    const spl = `index=${source} "${target}"`;
    const r = validate(spl);
    const g = one(r, "search.leadingWildcard", ["BEST016", "OPT_LEADING_WILDCARD"]);
    assert.equal(g.root.params?.target, target);
    assert.equal(spl.slice(g.root.start.offset, g.root.end.offset), `"${target}"`);
    assert.ok(g.root.problem.includes(target));
    assert.ok(r.optimizations?.find(o => o.id === "OPT_LEADING_WILDCARD")!.problemEn.includes(target));
  }
  assert.equal(cards(validate('index=x "blue*"'), "search.leadingWildcard").length, 0);
  const r = validate('index=x "*blue*" OR host="*blue*"');
  const pair = cards(r, "search.leadingWildcard");
  assert.equal(pair.length, 2);
  assert.notEqual(pair[0]!.root.start.offset, pair[1]!.root.start.offset);
  const list = 'index=x host IN ("blue*abc*", *abc*)';
  assert.equal(one(validate(list), "search.leadingWildcard").root.start.offset, list.lastIndexOf("*abc*"));
});

test("R1 F-134 / R2 F-103: join projection, right capacity and inner semantics stay distinct", () => {
  const projected = validate("index=demo | join host [search index=aux | stats count BY host]");
  const open = validate("index=x | join host [search index=y]");
  for (const r of [projected, open]) {
    assert.ok(r.is_valid);
    const limit = one(r, "limit.join_subsearch", ["BEST010", "LIMJOI", "OPT_JOIN_ALTERNATIVE"]);
    assert.equal(limit.root.params?.limit, 50000);
    assert.doesNotMatch(limit.root.suggestion!, /return/i);
    const join = one(r, "join.inner", ["BEST002", "SEM-JOI"]);
    assert.equal(join.root.stageId, limit.root.stageId);
    assert.notEqual(join.root.id, limit.root.id);
  }
  assert.equal(cards(projected, "join.projection").length, 0);
  assert.doesNotMatch(one(open, "join.projection", ["BEST010"]).root.suggestion!, /return/i);
  assert.equal(projected.warnings.filter((i) => i.code === "BEST010").length, 1);
});

test("R1 F-135 / R2 F-102: explicit left join suppresses only the unmatched-row claim", () => {
  for (const [l, r] of [["demo", "aux"], ["x", "y"]]) {
    const spl = `index=${l} | join type=left host [search index=${r} | fields host]`;
    const left = validate(spl);
    assert.ok(left.is_valid);
    assert.equal(left.warnings.some((w) => ["SEM-JOI", "BEST002"].includes(w.code)), false);
    one(left, "limit.join_subsearch");
    assert.equal(one(validate(spl.replace("left", "inner")), "join.inner").root.params?.explicit, true);
  }
});

test("R1 F-140 / R2 F-100 / R2 F-101: global stats, BY aggregation and enrichment differ", () => {
  for (const index of ["x", "demo"]) {
    const global = validate(`index=${index} | stats count`);
    assert.equal(global.issues.some((w) => w.code === "SEM-BY" || w.code === "SEM-STA"), false);
    const grouped = one(validate(`index=${index} | stats count BY host`), "group.excludes", ["SEM-BY"]);
    assert.deepEqual(grouped.root.params?.fields, ["host"]);
  }
  for (const command of ["eventstats", "streamstats"]) {
    const r = validate(`index=x | ${command} count AS n BY host`);
    assert.match(one(r, "group.enrich", ["SEM-BY"]).root.problem, /仍保留/);
    assert.equal(cards(r, "group.excludes").length, 0);
    assert.match(groupDiagnosticsByRootCause(r, "en").find((g) => g.root.ruleId === "SEM-BY")!.root.problem, /retained/);
    assert.equal(cards(validate(`index=x | ${command} count`), "group.enrich").length, 0);
  }
});

test("R1 F-141 / R2 F-098: repeated stages carry independent typed limits, not a stage count", () => {
  for (const [spl, reason, expected, unit, formatted] of [
    ["index=demo | stats count | stats count", "limit.stats_memory", 200, "MB", "200 MB"],
    ["index=x | sort host | sort source", "limit.sort", 10000, "rows", "10,000"],
  ] as const) {
    const r = validate(spl);
    const limits = cards(r, reason);
    assert.deepEqual(limits.map(g => g.root.stageIndex), [1, 2]);
    for (const { root } of limits) {
      assert.equal(root.params?.limit, expected);
      assert.equal(root.params?.unit, unit);
      assert.ok(root.problem.includes(formatted));
      assert.doesNotMatch(root.problem, /(?:约|为) 2 (?:条|行|MB)/);
    }
  }
  assert.equal(cards(validate("index=x | sort 0 host"), "limit.sort").length, 0);
});

test("R1 F-142 / R2 F-099: NOT is case-sensitive in both languages", () => {
  for (const spl of ['index=demo not color="red"', "index=x not host=x"]) {
    const r = validate(spl);
    const flag = r.warnings.find((w) => w.code === "BEST012")!;
    assert.doesNotMatch(flag.message, /case-insensitive/i);
    assert.match(flag.message, /NOT/);
    assert.match(one(r, "search.lowerNot").root.problem, /检索词/);
    assert.equal(cards(validate(spl.replace(" not ", " NOT ")), "search.lowerNot").length, 0);
  }
});

test("R1 F-143 / R2 F-096: a later unresolved macro cannot hide a prior catalog error", () => {
  for (const spl of ["index=demo | eval x=missing | `nope`", "index=x | eval y=absent | `other`"]) {
    const r = validate(spl, { context: {
      schemaFields: ["host", "source"], macros: { ok: { name: "ok", args: [], definition: "eval z=1" } },
    } });
    assert.equal(r.is_valid, false);
    const field = one(r, "field.missing", ["FLD001"]);
    assert.equal(field.root.stageIndex, 1);
    assert.equal(field.root.severity, "error");
    assert.equal(r.diagnostics![0]!.root.id, field.root.id);
    const macro = one(r, "macro.undefined", ["MAC001"]);
    assert.equal(macro.root.stageIndex, 2);
    assert.equal(macro.children.length, 0);
  }
});

test("R1 F-144 / R2 F-097: separate distinct field count, references and children", () => {
  for (const [spl, unique, references] of [
    ["index=demo | eval x=a | eval y=a | eval z=a", 1, 3],
    ["index=x | eval a=x1+x2 | eval b=x3+x4 | eval c=x5+x6", 6, 6],
  ] as const) {
    const { root, children, derivedCount } = one(validate(spl), "field.summary", ["FLD001"]);
    assert.equal(root.params?.fieldCount, unique);
    assert.equal(root.params?.referenceCount, references);
    assert.equal(derivedCount, 3);
    assert.equal(children.length, derivedCount);
    assert.equal(children.some((child) => child.id === root.id), false);
  }
});

test("R1 F-145: overloaded BEST014 entries can be filtered independently", () => {
  const r = validate('index=demo status IN ("red",) | spath');
  const warnings = r.warnings.filter((w) => w.code === "BEST014");
  assert.deepEqual(warnings.map(w => [w.reasonId, warningGroup(w)]), [
    ["search.inEmptyItem", "style"], ["spath.cost", "optimization"],
  ]);
  const style = groupWarnings(warnings, parseWarningGroups("style"));
  assert.equal(style.style.length, 1);
  assert.equal(style.optimization.length, 0);
});

test("R1 F-146: Chinese syntax cards never display fallback English prose", () => {
  const r = validate("index=demo | eval x=1, | where x=");
  const errors = r.errors.filter((i) => i.code === "SPL011");
  assert.equal(errors.length, 2);
  assert.deepEqual(errors.map(e => e.reasonId), ["eval.trailingComma", "where.missingOperand"]);
  errors.forEach((err, i) => {
    const zh = presentDiagnostic({ ...err, message: "Unexpected token", suggestion: "English only" }, i, r.ast);
    assert.doesNotMatch(JSON.stringify(zh), /Unexpected token|English only|Trailing comma/);
    for (const value of [zh.title, zh.problem, zh.suggestion]) assert.match(value!, /\p{Script=Han}/u);
    const en = presentDiagnostic(err, i, r.ast, "en");
    assert.doesNotMatch(en.problem, /\p{Script=Han}/u);
    assert.equal(zh.reasonId, en.reasonId);
  });
});

test("R1 F-157: streamstats time_window checks the known primary sort key", () => {
  const r = validate("index=demo | sort 0 host | streamstats time_window=5m count");
  assert.ok(r.is_valid);
  assert.equal(one(r, "streamstats.timeOrder").root.params?.field, "host");
  assert.equal(cards(validate("index=demo | sort 0 -_time | streamstats time_window=5m count"), "streamstats.timeOrder").length, 0);
  assert.equal(cards(validate("index=demo | sort 0 host | streamstats window=5 count"), "streamstats.timeOrder").length, 0);
});

test("R1 F-162 / R2 F-115: missing stage and unregistered command keep distinct SPL006 reasons", () => {
  for (const [index, command] of [["demo", "demo_command"], ["x", "demo_custom"]]) {
    const r = validate(`index=${index} | ${command} | | stats count`);
    const missing = one(r, "command.missing", ["SPL006"]);
    const unknown = one(r, "command.unknown", ["SPL006"]);
    assert.equal(missing.root.severity, "error");
    assert.equal(unknown.root.severity, "warning");
    assert.equal(unknown.root.params?.command, command);
    assert.notEqual(missing.root.title, unknown.root.title);
  }
});

test("R1 F-163: parser and missing-input SPL010 do not alias", () => {
  const r = validate('index=demo | eval a=1 b=2 | stats count | rex "(?<x>x)"');
  const comma = one(r, "eval.separator", ["SPL010"]);
  const raw = one(r, "sequence.raw", ["SPL010", "LIN001"]);
  assert.match(comma.root.title, /逗号/);
  assert.equal(raw.root.params?.field, "_raw");
  assert.notEqual(raw.root.stageId, comma.root.stageId);
  assert.doesNotMatch(raw.root.suggestion!, /逗号/);
  assert.equal(cards(r, "field.dropped").length, 0);
});

test("R1 F-164: catalog claims follow the selected profile, not an assumed live instance", () => {
  for (const profile of ["10.4.4", "10.0"] as const) {
    const r = validate("index=demo | mystery", { strict: true, profile });
    const group = one(r, "command.unknown", ["SPL013"]);
    assert.equal(group.root.profile, profile);
    assert.ok(group.root.problem.includes(profile));
    assert.ok(!group.root.problem.includes(profile === "10.0" ? "10.4.4" : "10.0"));
    assert.equal(buildValidationJsonDict(r).profile, profile);
  }
});

test("R2 F-110: BEST013 and LIMMVE use one effective batch memory value in both locales", () => {
  for (const context of [
    { effectiveLimits: { "mvexpand.max_mem_usage_mb": 128 } },
    { confLayers: { limits: { localText: "[mvexpand]\nmax_mem_usage_mb = 128\n" } } },
  ]) {
    const r = validate("index=x | mvexpand host", { context });
    const g = one(r, "limit.mvexpand", ["BEST013", "LIMMVE"]);
    assert.equal(g.root.ruleId, "BEST013");
    for (const item of r.warnings.filter((w) => ["BEST013", "LIMMVE"].includes(w.code))) {
      assert.equal(item.params?.limit, 128);
      assert.equal(item.params?.unit, "MB");
      for (const locale of ["zh-CN", "en"] as const) {
        const card = presentDiagnostic(item, 0, r.ast, locale);
        assert.match(card.problem, /128 MB/);
        assert.doesNotMatch(card.problem, /500/);
      }
    }
  }
});

test("Scope and expansion identity preserve duplicate-looking facts inside separate branches", () => {
  const spl = "| multisearch [search index=a | eval a=1 | eval b=2] [search index=b | eval a=1 | eval b=2]";
  const r = validate(spl);
  assert.ok(r.is_valid);
  assert.deepEqual(cards(r, "eval.merge").map((g) => g.root.scopeId), ["root/0:0", "root/0:1"]);
  const expanded = validate("`source`", { context: { macros: { source: {
    name: "source", args: [], definition: 'index=demo "*blue*" "*blue*"',
  } } } });
  const terms = cards(expanded, "search.leadingWildcard");
  assert.equal(terms.length, 2);
  assert.equal(terms[0]!.root.start.offset, terms[1]!.root.start.offset);
  assert.notEqual(terms[0]!.root.expandedStart?.offset, terms[1]!.root.expandedStart?.offset);
});

test("Standalone optimizer respects count expression and group field eligibility", () => {
  const eligible = "index=x | stats count BY host";
  const nested = 'index=x | stats count(eval(host="a" AND source="b")) AS hits';
  for (const [spl, expected] of [[eligible, true], [nested, false], ["index=x | stats count BY custom_field", false]] as const) {
    const r = validate(spl);
    const opts = analyzeOptimizations(r.ast!, spl);
    assert.equal(opts.some((o) => o.id === "OPT_TSTATS_OPPORTUNITY"), expected);
  }
});

test("Only drop evidence for the same field is merged with strict schema errors", () => {
  const r = validate("index=x | fields - host | eval x=host+other", { schemaFields: new Set(["host"]) });
  const removed = one(r, "field.dropped", ["FLD001", "LIN001"]);
  assert.equal(removed.root.severity, "error");
  assert.equal(removed.root.params?.field, "host");
  assert.equal(removed.root.params?.dropStageIndex, 1);
  assert.equal(one(r, "field.missing").root.params?.field, "other");
});

test("Unresolved upstream macro can only collect explicit dependent warnings", () => {
  const r = validate("`missing` | eval x=y | table z", {
    context: { macros: { ok: { name: "ok", args: [], definition: "index=x" } } },
    schemaFields: new Set(["host"]),
  });
  const g = one(r, "macro.undefined");
  assert.equal(g.root.stageIndex, 0);
  assert.equal(g.derivedCount, 2);
  assert.ok(g.children.every((c) => c.params?.unknownStageIndex === 0 && c.severity === "warning"));
  assert.deepEqual(r.diagnostics, groupDiagnosticsByRootCause(r));
});

test("A known ordering suppresses dedup advice but not the removal fact", () => {
  const unordered = validate("index=x | dedup host");
  one(unordered, "dedup.order", ["BEST001", "SEM-DED"]);
  for (const tail of ["sort 0 host | eval x=1 | dedup host", "dedup host sortby -_time"]) {
    const ordered = validate("index=x | " + tail);
    assert.equal(cards(ordered, "dedup.order").length, 0);
    one(ordered, "dedup.remove", ["SEM-DED"]);
  }
  one(validate("index=x | head"), "limit.head", ["LIMHEA", "SEM-FLT"]);
});

test("Narrow grouping never loses differing thresholds, uses no hardcoded cap when disabled", () => {
  const r = validate("index=x | mvexpand host", { context: { effectiveLimits: { "mvexpand.max_mem_usage_mb": 0 } } });
  assert.ok(!r.issues.some(i => i.code === "LIMMVE"));
  assert.doesNotMatch(one(r, "limit.mvexpand", ["BEST013"]).root.problem, /500|0 MB/);
  const base = validate("index=x | mvexpand host");
  const lim = base.issues.find(i => i.code === "LIMMVE")!;
  const second = { ...lim, params: { ...lim.params, limit: 47, value: 47 } };
  const grouped = groupDiagnosticsByRootCause({ ...base, issues: [...base.issues, second] });
  const facts = grouped.filter(g => g.root.reasonId === "limit.mvexpand");
  assert.equal(facts.length, 2);
  assert.match(facts[1]!.root.problem, /47 MB/);
});

test("Overlapping macro names retain the failed call's exact expanded stage", () => {
  const expression = "`sample`";
  const definition = "index=x | `sample`";
  const r = validate(expression, { context: { macros: { sample: { name: "sample", args: [], definition } } } });
  const { root } = one(r, "macro.cycle", ["MAC003"]);
  assert.equal(root.stageIndex, 1);
  assert.equal(root.start.offset, 0);
  assert.equal(root.end.offset, expression.length);
  assert.equal(root.expandedStart?.offset, definition.indexOf(expression));
  assert.equal(root.expandedEnd?.offset, definition.length);
  assert.equal(cards(r, "macro.instanceDepth").length, 0);
});

test("Effective row cap and incompatible references stay distinguishable in both locales", () => {
  const spl = "index=x [search index=y | fields host]";
  const r = validate(spl, { context: { effectiveLimits: {
    "searchresults.maxresultrows": 73, "search.max_subsearch_depth": 0,
  } } });
  const { root } = one(r, "limit.subsearch");
  assert.equal(root.params?.maxResultRows, 73);
  assert.equal(root.params?.subsearchMaxout, 10000);
  assert.equal(root.params?.conflict, 100);
  assert.equal(root.params?.limit, 73);
  for (const locale of ["zh-CN", "en"] as const) {
    const translated = groupDiagnosticsByRootCause(r, locale);
    const problem = translated.find(g => g.root.reasonId === "limit.subsearch")!.root.problem;
    assert.match(problem, /73.*10,000.*100/);
    const depth = translated.find(g => g.root.reasonId === "limit.subsearch_depth")!.root.problem;
    assert.match(depth, /1.*0/);
  }
  const known = validate(spl, { context: { effectiveLimits: { "subsearch.maxout": 34 } } });
  assert.doesNotMatch(one(known, "limit.subsearch").root.problem, /10,000|100/);
});

test("Legacy issue presentation does not infer unknown caps from English text", () => {
  const r = validate("index=x | head");
  const { start, end } = one(r, "limit.head").root;
  for (const code of ["LIMHEA", "LIMTAI", "LIMSUB", "LIMTRA"]) {
    for (const locale of ["zh-CN", "en"] as const) {
      const card = presentDiagnostic({ start, end, code, message: "stage 15", severity: "warning" }, 0, null, locale);
      assert.ok(card.problem.trim());
      assert.doesNotMatch(card.problem, /15|undefined|[ ]。|No per-group|未设单组/);
    }
  }
});
