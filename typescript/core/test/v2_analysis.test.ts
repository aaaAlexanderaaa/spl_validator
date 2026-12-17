import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { applyFixes, validate, groupDiagnosticsByRootCause } from "../src/index.js";

describe("Boolean filter tree AST & Keep/Excluded semantics", () => {
  it("respects opposite Splunk precedence: search (NOT > OR > AND) vs where (NOT > AND > OR)", () => {
    const res = validate(
      'index=sec a=1 b=2 OR c=3 NOT status=200 | where x=1 AND y=2 OR z=3 AND isnotnull(user)',
    );
    assert.equal(res.is_valid, true);
    assert.equal(res.filterStages?.length, 2);

    // Stage 0: search -> AND(index=sec, a=1, OR(b=2, c=3), NOT(status=200))
    const searchTree = res.filterStages![0]!;
    assert.equal(searchTree.mode, "search");
    assert.equal(searchTree.root.kind, "and");
    assert.ok(searchTree.root.children?.some((c) => c.kind === "or"), "search OR must bind tighter than AND");
    assert.ok(searchTree.root.children?.some((c) => c.kind === "not"), "NOT node must be captured");
    assert.match(searchTree.keepSummaryZh, /同时满足/);
    assert.match(searchTree.dropSummaryZh, /过滤掉/);

    // Stage 1: where -> OR(AND(x=1, y=2), AND(z=3, isnotnull(user)))
    const whereTree = res.filterStages![1]!;
    assert.equal(whereTree.mode, "where");
    assert.equal(whereTree.root.kind, "or", "where AND must bind tighter than OR");
    assert.equal(whereTree.root.children?.length, 2);
    assert.equal(whereTree.root.children?.[0]?.kind, "and");
    assert.equal(whereTree.root.children?.[1]?.kind, "and");
  });

  it("parses IN lists, functions, regex, dedup, and head row-pruning stages", () => {
    const res = validate(
      'index=web status IN (401, 403, 500) | where match(uri, "/admin") AND in(method, "POST", "PUT") | regex _raw!="healthcheck" | dedup user | head 50',
    );
    assert.equal(res.filterStages?.length, 5);
    assert.equal(res.filterStages?.[0]?.mode, "search");
    assert.equal(res.filterStages?.[1]?.mode, "where");
    assert.equal(res.filterStages?.[2]?.mode, "regex");
    assert.match(res.filterStages![2]!.dropSummaryZh, /healthcheck/);
    assert.equal(res.filterStages?.[3]?.mode, "dedup");
    assert.equal(res.filterStages?.[4]?.mode, "head");
    assert.match(res.filterStages![4]!.keepSummaryZh, /50/);
  });

  it("parses where arithmetic expressions, boolean functions, truthy fields, and remaps macro offsets back to original SPL", () => {
    const arith = validate(
      'index=main | where (a + b) > 10 AND count > avg + 2 * sd AND true() AND is_alert AND _time > relative_time(now(), "-1h")',
    );
    const wStage = arith.filterStages?.find((s) => s.mode === "where");
    assert.ok(wStage);
    assert.equal(wStage.conditionCount, 5);
    assert.equal(wStage.root.kind, "and");
    const labels = (wStage.root.children ?? []).map((c) => c.labelZh);
    assert.ok(labels.some((l) => l.includes("(a + b) > 10")), `missing paren arithmetic LHS: ${labels.join(" | ")}`);
    assert.ok(labels.some((l) => l.includes("count > avg + 2 * sd")), `missing arithmetic RHS: ${labels.join(" | ")}`);
    assert.ok(labels.some((l) => l.includes("恒为真")), `missing true() label: ${labels.join(" | ")}`);
    assert.ok(labels.some((l) => l.includes("is_alert 为真")), `missing truthy field label: ${labels.join(" | ")}`);
    assert.ok(labels.some((l) => l.includes('relative_time(now(), "-1h")')), `clean nested call formatting: ${labels.join(" | ")}`);

    // Macro offset remapping: clicking a where predicate must map into original SPL, not expanded SPL
    const origSpl = "`my_base`\n| where status >= 500 AND user != \"admin\"";
    const withMacro = validate(origSpl, {
      context: {
        macros: {
          my_base: {
            name: "my_base",
            args: [],
            definition: "index=prod_web sourcetype=access_combined host=edge-* region=us-east-1",
          },
        },
      },
    });
    const mw = withMacro.filterStages?.find((s) => s.mode === "where");
    assert.ok(mw);
    assert.equal(origSpl.slice(mw.start.offset, mw.end.offset), 'where status >= 500 AND user != "admin"');
    const firstLeaf = mw.root.children?.[0];
    assert.ok(firstLeaf?.start && firstLeaf?.end);
    assert.equal(origSpl.slice(firstLeaf.start.offset, firstLeaf.end.offset), "status >= 500");
  });
});

describe("Deep performance & efficiency optimizer", () => {
  it("flags leading wildcard, missing index, early mvexpand, join with active local limits, and tstats opportunity", () => {
    const heavy = validate(
      'CommandLine="*powershell*" | mvexpand items | where score > 50 | join user [search index=users] | table *',
      {
        context: {
          confLayers: {
            limits: { localText: "[join]\nsubsearch_maxout = 75000\n" },
          },
        },
      },
    );
    const ids = new Set((heavy.optimizations ?? []).map((o) => o.id));
    assert.ok(ids.has("OPT_MISSING_INDEX"));
    assert.ok(ids.has("OPT_LEADING_WILDCARD"));
    assert.ok(ids.has("OPT_EARLY_MVEXPAND"));
    assert.ok(ids.has("OPT_JOIN_ALTERNATIVE"));
    assert.ok(ids.has("OPT_TABLE_WILDCARD"));

    const joinOpt = heavy.optimizations?.find((o) => o.id === "OPT_JOIN_ALTERNATIVE");
    assert.match(joinOpt!.problemZh, /50,000/); // Even with a 75k join cap, searchresults still limits it.

    const tstatsCand = validate("index=web sourcetype=access_combined | stats count by host");
    assert.ok((tstatsCand.optimizations ?? []).some((o) => o.id === "OPT_TSTATS_OPPORTUNITY"));
  });
});

describe("Plain-language Chinese diagnostics & root-cause grouping", () => {
  it("collapses cascading unknown-field warnings under an unexpanded macro root without exposing cryptic codes", () => {
    const res = validate(
      "`unloaded_sec_macro` | eval risk = severity * 2 | where risk > 10 | stats count by src_ip dest_ip",
      {
        context: {
          macros: {
            known_other: { name: "known_other", args: [], definition: "index=sec" },
          },
        },
        schemaFields: new Set(["host", "source", "sourcetype"]),
        schemaMissingSeverity: "warning",
      },
    );
    const groups = groupDiagnosticsByRootCause(res, "zh-CN");
    const macroGroup = groups.find((g) => g.root.ruleId === "MAC001");
    assert.ok(macroGroup, "expected MAC001 root group");
    assert.ok(macroGroup.derivedCount >= 1, "expected cascading FLD001 warnings folded under MAC001");
    assert.doesNotMatch(macroGroup.root.title, /MAC001|FLD001|SPL\d{3}/, "UI title must not expose cryptic code");
    assert.match(macroGroup.root.categoryLabel, /宏展开/);
    assert.ok(macroGroup.root.stageIndex >= 0);

    // Also verify grouping of 3+ missing-field diagnostics across stages when no macro is involved
    const noMacro = validate("index=main | where foo_a=1 | eval b=foo_b | eval c=foo_c | table foo_d", {
      schemaFields: new Set(["host"]),
      schemaMissingSeverity: "warning",
    });
    const noMacroGroups = groupDiagnosticsByRootCause(noMacro, "zh-CN");
    const fldGroup = noMacroGroups.find((g) => g.root.ruleId === "FLD001");
    assert.ok(fldGroup && fldGroup.derivedCount >= 2, "expected 3+ FLD001 across stages grouped into one root card");
  });
});

describe("Macro-aware AutoFix & accurate lookup/tstats/sequential-eval lineage", () => {
  it("generates safe eval-merge AutoFixes outside expanded macros and validates merged sequential eval cleanly", () => {
    const spl = [
      "`demo_events`",
      "| eval a = 1",
      "| eval b = 2",
      "| eval total = a + b",
      "| table _time, total",
    ].join("\n");
    const ctx = {
      macros: {
        demo_events: { name: "demo_events", args: [], definition: "index=demo sourcetype=demo:events" },
      },
      schemaFields: ["host", "source", "sourcetype"],
    };
    const r1 = validate(spl, { strict: true, context: ctx });
    assert.ok((r1.fixes?.length ?? 0) === 2, `expected 2 eval-merge fixes, got ${r1.fixes?.length}`);
    const fixed = applyFixes(spl, r1.fixes!).fixedSpl;
    assert.match(fixed, /`demo_events`/);
    assert.match(fixed, /eval a = 1, b = 2, total = a \+ b/);
    const r2 = validate(fixed, { strict: true, context: ctx });
    assert.equal(r2.is_valid, true, `expected fixed query valid, errors: ${JSON.stringify(r2.errors)}`);
  });

  it("parses dotted lookup table names and tstats aliases without bogus FLD001", () => {
    const lkp = validate(
      "index=web | lookup service_owners.csv endpoint OUTPUT team tier | stats count BY team endpoint",
      { schemaFields: new Set(["endpoint"]), schemaMissingSeverity: "warning" },
    );
    const lkpStage = lkp.lineage?.stages[1];
    assert.deepEqual(lkpStage?.reads, ["endpoint"]);
    assert.deepEqual(lkpStage?.writes, ["team", "tier"]);
    assert.equal(lkp.warnings.some((w) => w.code === "FLD001" && w.message.includes("team")), false);

    const ts = validate(
      "| tstats count AS event_count WHERE index=_internal BY _time host span=15m | eval eps = event_count / 900 | stats avg(eps) BY host",
      { schemaMissingSeverity: "warning" },
    );
    assert.ok(ts.lineage?.stages[0]?.writes.includes("event_count"));
    assert.ok(ts.lineage?.stages[0]?.writes.includes("host"));
    assert.equal(ts.warnings.some((w) => w.code === "FLD001" && w.message.includes("event_count")), false);
  });

  it("handles Splunk inline ```comments```, dotted-field IN/NOT IN, CIDR values, and single-quoted fields in where/eval", () => {
    const spl = [
      'index=sensor_logs name="http_events" sourcetype="sensor:results"',
      '  (net.http.url IN ("*<script>*", ```"*commented_out*",``` "*etc/passwd*"))',
      "  ``` internal ipv4 only ```",
      "  AND (net.orig_h=172.16.0.0/12 OR net.resp_h=172.16.0.0/12)",
      "  ``` skip scanners ```",
      "  AND NOT net.orig_h IN (198.51.100.0/24, 203.0.113.0/24)",
      '  AND NOT (host = "edge*" AND net.path = "*/proxy*")',
      "``` drop forwarded probes ```",
      `| where !(match('net.http.host', "^\\d+\\.\\d+\\.\\d+\\.\\d+$") and 'net.http.host'!='net.resp_h')`,
      '| eval body=json_object(```basic``` "ts", \'net.ts\', "url", \'net.http.url\'), ext=json_object()',
    ].join("\n");

    const res = validate(spl);
    assert.equal(res.is_valid, true, `unexpected errors: ${JSON.stringify(res.errors)}`);
    assert.equal(
      res.warnings.some((w) => w.code === "SPL052"),
      false,
      "valid Splunk inline ```comments``` must not trigger SPL052",
    );
    assert.equal(res.filterStages?.length, 2);

    const leadingCommentGen = validate("```note before pipe```\n| tstats count WHERE index=main BY host");
    assert.equal(
      leadingCommentGen.warnings.some((w) => w.code === "SPL052"),
      true,
      "```comment``` placed before a leading generating command must trigger SPL052",
    );

    const s0 = res.filterStages![0]!;
    const children0 = s0.root.children ?? [];
    const urlIn = children0.find((c) => c.kind === "in_list" && c.field === "net.http.url");
    assert.ok(urlIn, "dotted-field net.http.url IN (...) must parse as in_list");
    assert.deepEqual(urlIn!.values, ['"*<script>*"', '"*etc/passwd*"']);

    const cidrOr = children0.find((c) => c.kind === "or");
    assert.equal(cidrOr?.comment, "internal ipv4 only");
    assert.equal(cidrOr?.children?.[0]?.value, "172.16.0.0/12");

    const notCidrIn = children0.find((c) => c.kind === "not" && c.children?.[0]?.kind === "in_list");
    assert.equal(notCidrIn?.comment, "skip scanners");
    assert.deepEqual(notCidrIn?.children?.[0]?.values, ["198.51.100.0/24", "203.0.113.0/24"]);

    const s1 = res.filterStages![1]!;
    assert.equal(s1.comment, "drop forwarded probes");
    assert.equal(s1.root.kind, "not");
    assert.equal(s1.root.children?.[0]?.kind, "and");
    assert.equal(s1.root.children?.[0]?.children?.[0]?.field, "'net.http.host'");

    // Lineage tracks single-quoted fields in where & eval without matching <script> inside quotes
    assert.equal(res.lineage?.stages[0]?.reads.includes("script"), false);
    assert.ok(res.lineage?.stages[0]?.reads.includes("net.http.url"));
    assert.deepEqual(res.lineage?.stages[1]?.reads.sort(), ["net.http.host", "net.resp_h"]);
    assert.deepEqual(res.lineage?.stages[2]?.reads.sort(), ["net.http.url", "net.ts"]);
    assert.deepEqual(res.lineage?.stages[2]?.writes.sort(), ["body", "ext"]);
  });
});
