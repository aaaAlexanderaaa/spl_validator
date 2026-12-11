import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { validate, parseMacrosConf } from "../src/index.js";

describe("Multi-ecosystem public SPL corpora regression suite", () => {
  it("validates SplunkAdmins tstats prestats=t -> timechart with trailing span option", () => {
    const res = validate(
      "| tstats prestats=t summariesonly=t allow_old_summaries=t count from datamodel=$dm$ by _time span=10s | timechart count span=10s",
    );
    assert.equal(res.is_valid, true, JSON.stringify(res.errors));
  });

  it("validates tstats grouped by _time host into timechart sum(count) by host", () => {
    const res = validate(
      '| tstats count WHERE index=_internal sourcetype=splunkd by splunk_server _time span=10m | timechart span=10m sum(count) by splunk_server',
    );
    assert.equal(res.is_valid, true, JSON.stringify(res.errors));
  });

  it("still rejects timechart after stats when _time was dropped", () => {
    const res = validate("index=main | stats count by host | timechart count");
    assert.equal(res.is_valid, false);
    assert.ok(res.errors.some((e) => e.code === "SPL010"));
  });

  it("validates MetricsExplorer Dashboard Studio mstats + $token|s$ queries", () => {
    const res = validate(
      '| mstats avg(_value) AS val WHERE index=$metric_idx$ metric_name=$metric|s$ earliest=$time.earliest$ latest=$time.latest$ span=5m BY host | eval val_round = round(val, 2)',
    );
    assert.equal(res.is_valid, true, JSON.stringify(res.errors));
  });

  it("validates splunk/security_content multi-stage prompt injection with macro expansion and filter trees", () => {
    const macros = parseMacrosConf(
      [
        "[aws_bedrock_claude]",
        "definition = index=aws_bedrock sourcetype=aws:bedrock:invocation",
        "",
        "[security_content_ctime(1)]",
        "args = field",
        'definition = convert timeformat="%Y-%m-%dT%H:%M:%S" ctime($field$)',
      ].join("\n"),
    );
    const spl = [
      "`aws_bedrock_claude`",
      '| rename "identity.arn" AS user_arn, "input.inputBodyJson.messages{}.content{}.text" AS prompt_mv',
      '| eval prompt_text = mvjoin(prompt_mv, " || ")',
      "| where isnotnull(prompt_text) AND isnotnull(user_arn)",
      '| eval s1 = if(match(prompt_text, "(?i)ignore"), 1, 0)',
      '| eval s2 = if(match(prompt_text, "(?i)jailbreak"), 1, 0)',
      "| eval total = s1 + s2",
      "| where s1 == 1 OR s2 == 1 OR total >= 2",
      "| stats count earliest(_time) AS firstTime BY user_arn",
      "| `security_content_ctime(firstTime)`",
    ].join("\n");

    const res = validate(spl, { context: { macros } });
    assert.equal(res.is_valid, true, JSON.stringify(res.errors));
    assert.equal(res.macroExpansion?.didExpand, true);
    assert.ok((res.filterStages ?? []).length >= 3, "expected base search + 2 where filter trees");
  });

  it("validates Cisco ASA search IN + NOT IN boolean tree and Opnsense iseval macro handling", () => {
    const macros = parseMacrosConf(
      [
        "[cisco_asa]",
        "definition = index=net sourcetype=cisco:asa",
        "",
        "[dynamic_window(1)]",
        "args = days",
        "iseval = 1",
        'definition = tostring(relative_time(now(), "-" . $days$ . "d"))',
      ].join("\n"),
    );
    const asa = validate(
      '`cisco_asa` message_id IN (111008, 111010) command="logging *" NOT command IN ("*notifications*", "*debugging*") | fillnull | stats count by host',
      { context: { macros } },
    );
    assert.equal(asa.is_valid, true, JSON.stringify(asa.errors));
    assert.equal(asa.filterStages?.[0]?.root.kind, "and");
    assert.ok(asa.filterStages?.[0]?.root.children?.some((c) => c.kind === "not"));

    const opnsense = validate("index=fw | where _time > `dynamic_window(7)`", { context: { macros } });
    assert.ok(opnsense.warnings.some((w) => w.code === "MAC004"), "expected MAC004 warning for iseval macro");
  });
});
