import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { groupDiagnosticsByRootCause, validate } from "../src/index.js";

describe("Parser, lexer, and Chinese diagnostic catalog consistency regressions", () => {
  it("parses multiline double-quoted rex regexes without SPL004 or cascading pipe splits", () => {
    const spl = [
      'earliest=-20m@m latest=-5m@m index=sensor_logs source="/var/log/agent.log"',
      '| rex field=tls.hostname "(?<tag>(CMD_A',
      "|CMD_B",
      "|CMD_C",
      '|CMD_D)-[A-Za-z0-9]{16}\\.)"',
      '| search tag=* AND tag!=""',
      '| eval body=json_object(```meta``` "tag", \'tag\', "host", \'tls.hostname\')',
    ].join("\n");

    const res = validate(spl, { strict: false });
    assert.equal(res.is_valid, true, `unexpected errors: ${JSON.stringify(res.errors)}`);
    assert.equal(res.warnings.some((w) => w.code === "SPL006"), false);
    // Downstream `search tag=*` depends on `tag` extracted by `rex`, so BEST009 / OPT_EARLY_REX must not fire.
    assert.equal(res.warnings.some((w) => w.code === "BEST009"), false);
    assert.equal((res.optimizations ?? []).some((o) => o.id === "OPT_EARLY_REX"), false);
    const bodyJson = res.outputSchema?.jsonFields.find((f) => f.field === "body");
    assert.ok(bodyJson && bodyJson.flattenedKeys.length === 2);
  });

  it("still flags BEST009 / OPT_EARLY_REX when downstream filter is independent of rex captures", () => {
    const spl = 'index=sensor_logs | rex field=msg "(?<extracted>[0-9]+)" | search status=200';
    const res = validate(spl, { strict: false });
    assert.equal(res.is_valid, true);
    assert.equal(res.warnings.some((w) => w.code === "BEST009"), true);
    assert.equal((res.optimizations ?? []).some((o) => o.id === "OPT_EARLY_REX"), true);
  });

  it("handles eval dot concatenation directly followed by function calls (with or without spaces)", () => {
    const compact =
      "index=main | eval artifact_id=md5(random().ts.md5(event_time.event_type.orig_host.src_ip.dest_ip))";
    const spaced =
      "index=main | eval artifact_id=md5(random() . ts . md5(event_time . event_type . orig_host))";

    for (const spl of [compact, spaced]) {
      const res = validate(spl, { strict: false });
      assert.equal(res.is_valid, true, `unexpected errors for ${spl}: ${JSON.stringify(res.errors)}`);
    }

    // Spaced dot concatenation must keep separate field references in lineage rather than a fake dotted field
    const spacedRes = validate("index=main | eval full = first_name . last_name", { strict: false });
    assert.equal(spacedRes.is_valid, true);
    const reads = spacedRes.lineage?.stages[1]?.reads ?? [];
    assert.ok(reads.includes("first_name") && reads.includes("last_name"));
    assert.equal(reads.includes("first_name.last_name"), false);
  });

  it("supports subsearches inside eval assignments, function calls, concatenation, and where IN", () => {
    const queries = [
      [
        "index=main | eval matched_ids = [",
        '  | inputlookup rules_catalog.csv where level="critical" OR level="high"',
        '  | eval rule_q=replace(replace(search,"\\\\\\\\","\\\\\\\\\\\\\\\\"),"\\"","\\\\\\"")',
        '  | eval hit="if(searchmatch(\\"" . rule_q . "\\"), \\"" . id . "\\", null())"',
        "  | stats values(hit) as hit_list",
        '  | eval full="mvappend(" . mvjoin(hit_list, ",") . ")"',
        "  | table full",
        "  | return $full",
        "]",
      ].join("\n"),
      'index=main | eval a = [ | inputlookup a.csv | return $x ], b = [ | inputlookup b.csv | return $y ]',
      'index=main | eval tagged = [ | inputlookup a.csv | return $v ] . "_ok"',
      'index=main | eval val = coalesce([ | inputlookup a.csv | return $v ], "fallback")',
      'index=main | where user IN [ | inputlookup allowlist.csv | return $user ]',
    ];
    for (const spl of queries) {
      const res = validate(spl, { strict: false });
      assert.equal(res.is_valid, true, `unexpected errors for ${spl}: ${JSON.stringify(res.errors)}`);
    }
  });

  it("supports clause keywords as field names, unary plus, multiline macros, paths/macros in IN, and triple backticks inside quotes", () => {
    const queries = [
      'index=main | eval output="ok", by=user, over="x", where="y", score=+1 | eval low=lower(output)',
      'index=main format!="json" cluster!="prod" return!=0',
      'index=main cmd="*```*"',
      'index=main path IN (/usr/bin/*, C:\\Windows\\*) AND user IN (`trusted_users`, "admin")',
      'index=main | where user IN (`trusted_users`, "admin") AND field IN (lower(a), b . "_1", -1)',
      'index=main | eval x=1 `my_macro(\n"arg1",\n"arg2"\n)`',
      "| multisearch [ search index=a ] [ search index=b ] | stats count as output by host",
    ];
    for (const spl of queries) {
      const res = validate(spl, { strict: false });
      assert.equal(res.is_valid, true, `unexpected errors for ${spl}: ${JSON.stringify(res.errors)}`);
    }
  });

  it("validates nested unknown functions inside binary expressions within function arguments", () => {
    const res = validate('index=main | eval x = md5(a . totally_unknown_fn_xyz(b))', { strict: false });
    assert.equal(res.is_valid, false);
    assert.ok(res.errors.some((e) => e.code === "SPL023"));
    const zh = groupDiagnosticsByRootCause(res, "zh-CN");
    const errCard = zh.find((g) => g.root.ruleId === "SPL023");
    assert.ok(errCard && errCard.root.title.includes("未识别的函数"), `got: ${errCard?.root.title}`);
  });

  it("maps SPL011/SPL010/SPL012/BEST011-015 Chinese diagnostics accurately without mislabeling as unclosed comments", () => {
    // Missing comma between adjacent quoted strings in IN (...) must NOT report unclosed ``` comment
    const missingCommaIn = validate(
      'index=edr Type="DNS" AND NOT domain IN ("*.a.example""*.b.example","*.c.example")',
      { strict: false },
    );
    assert.equal(missingCommaIn.is_valid, false);
    const zhIn = groupDiagnosticsByRootCause(missingCommaIn, "zh-CN");
    assert.ok(zhIn.some((g) => g.root.title.includes("IN (...)")), `got: ${JSON.stringify(zhIn)}`);
    assert.equal(zhIn.some((g) => g.root.title.includes("注释")), false);

    // eval missing comma must report eval comma, not missing pipe
    const evalNoComma = validate("| makeresults | eval a=1 b=2", { strict: false });
    const zhEval = groupDiagnosticsByRootCause(evalNoComma, "zh-CN");
    assert.ok(zhEval.some((g) => g.root.title.includes("逗号")), `got: ${JSON.stringify(zhEval)}`);
    assert.equal(zhEval.some((g) => g.root.title.includes("管道分隔符")), false);

    // lowercase in / not and trailing comma in IN must not report rex / spath / time range
    const styleIn = validate('index=main not status in ("200", "301",)', { strict: false });
    const zhStyle = groupDiagnosticsByRootCause(styleIn, "zh-CN");
    assert.equal(zhStyle.some((g) => g.root.title.includes("spath") || g.root.title.includes("正则")), false);
    assert.ok(zhStyle.some((g) => g.root.ruleId === "BEST011" && g.root.title.includes("IN")));
    assert.ok(zhStyle.some((g) => g.root.ruleId === "BEST012" && g.root.title.includes("NOT")));
    assert.ok(zhStyle.some((g) => g.root.ruleId === "BEST014" && g.root.title.includes("逗号")));
  });
});
