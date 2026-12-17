// Role: Tests for pipeline field lineage provenance tracing, dropped-field LIN001 diagnostics, and deterministic AutoFix rewriter.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { validate, applyFixes, parseCsvHeader } from "../src/index.js";

describe("pipeline field lineage & provenance tracing", () => {
  it("traces multi-stage output fields back to their exact root inputs (rex -> eval -> lookup -> stats -> rename)", () => {
    const users = parseCsvHeader("user,department\n", "users.csv");
    const spl = [
      'index=web sourcetype=access_combined',
      '| rex field=_raw "ms=(?<raw_ms>\\d+)"',
      "| eval duration_s = round(raw_ms / 1000, 2)",
      "| lookup users user OUTPUT department AS owner_dept",
      "| stats avg(duration_s) AS avg_sec count BY host, owner_dept",
      "| rename avg_sec AS p_avg_sec",
    ].join("\n");

    const res = validate(spl, { strict: true, context: { lookups: { users } } });
    assert.equal(res.errors.length, 0, res.errors.map((e) => e.message).join("; "));
    assert.ok(res.lineage);

    const lineage = res.lineage;
    assert.deepEqual(lineage.finalFields.sort(), ["count", "host", "owner_dept", "p_avg_sec"]);

    // p_avg_sec <- rename(avg_sec) <- stats:avg(duration_s) <- eval(raw_ms) <- rex(_raw)
    const pAvg = lineage.outputOrigins["p_avg_sec"];
    assert.ok(pAvg, "Expected provenance trace for p_avg_sec");
    assert.deepEqual(pAvg.rootFields, ["_raw"]);

    // owner_dept <- lookup(users.department) keyed by user
    const dept = lineage.outputOrigins["owner_dept"];
    assert.ok(dept, "Expected provenance trace for owner_dept");
    assert.ok(dept.rootFields.includes("user"));
    assert.ok(dept.externalSources.includes("lookup:users.department"));

    // Transforming stats stage records dropped fields (e.g., _raw, raw_ms, duration_s)
    const statsStage = lineage.stages.find((s) => s.canonicalCommand === "stats")!;
    assert.equal(statsStage.dropsUnmentioned, true);
    assert.ok(statsStage.dropped.includes("duration_s"));
    assert.ok(statsStage.dropped.includes("_raw"));
  });

  it("emits LIN001 when a downstream command references a field dropped by an earlier stats or rename", () => {
    const afterStats = validate("index=web | eval latency=bytes/10 | stats count BY host | where latency > 5");
    assert.ok(afterStats.lineage);
    const lin = afterStats.lineage.diagnostics.find((d) => d.code === "LIN001" && d.field === "latency");
    assert.ok(lin, "Expected LIN001 for 'latency' dropped by stats");
    assert.equal(lin.droppedByCommand, "stats");
    assert.ok(afterStats.warnings.some((w) => w.code === "LIN001"));

    const afterRename = validate("index=web | rename host AS server_name | where host == \"a\"");
    const linRen = afterRename.lineage!.diagnostics.find((d) => d.code === "LIN001" && d.field === "host");
    assert.ok(linRen, "Expected LIN001 for 'host' replaced by rename");
    assert.equal(linRen.droppedByCommand, "rename");
  });

  it("preserves upstream fields across eventstats without dropping them", () => {
    const res = validate("index=web | eval latency=bytes/10 | eventstats avg(latency) AS avg_lat BY host | where latency > avg_lat");
    assert.equal(res.lineage!.diagnostics.filter((d) => d.code === "LIN001").length, 0);
    assert.ok(res.lineage!.finalFields.includes("latency"));
    assert.ok(res.lineage!.finalFields.includes("avg_lat"));
  });
});

describe("deterministic AutoFix rewriter", () => {
  it("merges consecutive evals (BEST008) without changing lowercase search terms", () => {
    const spl = "index=web status=500 or status=502 | eval a=1 | eval b=a+2";
    const res = validate(spl);
    assert.ok(res.fixes && res.fixes.length >= 2);

    const outcome = applyFixes(spl, res.fixes, { onlySafe: true });
    assert.equal(outcome.fixedSpl, "index=web status=500 or status=502 | eval a=1, b=a+2");
    assert.ok(outcome.diff.some((d) => d.kind === "remove"));
    assert.ok(outcome.diff.some((d) => d.kind === "add"));

    // Re-validating fixed SPL must stay valid and eliminate BEST008!
    const rechecked = validate(outcome.fixedSpl);
    assert.equal(rechecked.errors.length, 0);
    assert.equal(rechecked.warnings.filter((w) => w.code === "BEST008").length, 0);
  });

  it("does not guess missing pipes or quotes; strips an explicit SPL editor wrapper", () => {
    const missingPipe = "index=test\neval x=1";
    const r1 = validate(missingPipe);
    const o1 = applyFixes(missingPipe, r1.fixes ?? [], { onlySafe: true });
    assert.equal(o1.fixedSpl, missingPipe);
    const broken = 'index=test | eval z="';
    assert.equal(applyFixes(broken, validate(broken).fixes ?? [], { onlySafe: true }).fixedSpl, broken);
    assert.equal(validate(o1.fixedSpl).errors.length, 0);

    const fenced = "```spl\nindex=web | stats count BY host\n```";
    const r2 = validate(fenced);
    const o2 = applyFixes(fenced, r2.fixes ?? [], { onlySafe: true });
    assert.equal(o2.fixedSpl, "index=web | stats count BY host");
    assert.equal(validate(o2.fixedSpl).errors.length, 0);
  });

  it("adds explicit type=inner to bare join (BEST002) and suggests explicit fields for table * (BEST007)", () => {
    const spl = "index=web | join host [ search index=auth | fields host ] | table *";
    const res = validate(spl);
    assert.ok(res.fixes!.some((f) => f.ruleCode === "BEST002" && f.safe));
    assert.ok(res.fixes!.some((f) => f.ruleCode === "BEST007" && !f.safe));

    const safeOnly = applyFixes(spl, res.fixes!, { onlySafe: true });
    assert.ok(safeOnly.fixedSpl.includes("| join type=inner host"));
    assert.ok(safeOnly.fixedSpl.includes("| table *"));

    const allApplied = applyFixes(spl, res.fixes!, { onlySafe: false });
    assert.ok(!allApplied.fixedSpl.includes("| table *"));
  });
});
