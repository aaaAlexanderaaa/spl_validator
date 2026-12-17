// Role: Verify edit intent, provenance, transaction conflicts, semantic revalidation and idempotence.
import test from "node:test";
import assert from "node:assert/strict";
import {
  applyFixes, parseMacrosConf, suggestFixes, validate, type AutoFixEdit,
} from "../src/index.js";

function safe(q: string, edits = validate(q).fixes!) {
  return applyFixes(q, edits, { onlySafe: true }).fixedSpl;
}

test("R1 F-005 / R2 F-001: a lowercase term is not an operator or an automatic rewrite", () => {
  for (const q of ["red or blue", "index=x alpha or beta"]) {
    const r = validate(q);
    assert.equal(r.filterStages![0]!.root.kind, "and");
    assert.ok(r.fixes!.some((e) => e.ruleCode === "SPL-BOOL" && !e.safe));
    assert.equal(safe(q, r.fixes!), q);
    const manual = applyFixes(q, r.fixes!).fixedSpl;
    assert.equal(manual, q.replace(" or ", " OR "));
    assert.notDeepEqual(validate(manual).filterStages![0]!.root, r.filterStages![0]!.root);
    assert.equal(validate(manual).fixes!.some((e) => e.ruleCode === "SPL-BOOL"), false);
  }
  const quoted = 'index=x label="red or blue" ``` and not ```';
  assert.equal(validate(quoted).fixes!.some((f) => f.ruleCode === "SPL-BOOL"), false);
});

test("R1 F-006 / R2 F-002: a command-named keyword and a newline do not imply a missing pipe", () => {
  for (const q of ["index=demo stats", "index=x\nstats count"]) {
    const r = validate(q);
    assert.deepEqual(r.errors, []);
    assert.deepEqual(r.ast!.commands.map((c) => c.name), ["search"]);
    assert.equal(r.fixes!.some((f) => f.ruleCode === "SPL012" && f.safe), false);
    assert.equal(safe(q, r.fixes!), q);
    const explicit = validate(q.replace("stats", "| stats"));
    assert.deepEqual(explicit.ast!.commands.map((c) => c.name), ["search", "stats"]);
    assert.equal(explicit.is_valid, q.endsWith("count"));
  }
});

test("R1 F-007: stale edits are refused, including when the old slice still matches", () => {
  const q = "index=demo | eval a=1 | eval b=2";
  const r = validate(q);
  const edits = JSON.parse(JSON.stringify(r.fixes!)) as AutoFixEdit[];
  const edit = edits.find((f) => f.ruleCode === "BEST008")!;
  assert.ok(edit.safe && edit.snapshotId && edit.verificationId);
  assert.equal(edit.originalText, " | eval");
  assert.equal(safe(q, edits), "index=demo | eval a=1, b=2");
  for (const stale of [q.replace("a=1", "a=100"), q.replace("a=1", "a=9"), q + " | head 1"]) {
    const out = applyFixes(stale, edits, { onlySafe: true });
    assert.equal(out.fixedSpl, stale);
    assert.deepEqual(out.appliedIds, []);
    assert.equal(out.skippedReasons![0]!.reason, "stale");
    assert.deepEqual(suggestFixes(stale, r), []);
  }
  assert.equal(safe(q, [{ ...edit, replacement: "" }]), q);
  assert.equal(safe(q, [{ ...edit, snapshotId: undefined }]), q);
  assert.equal(safe(q, [{ ...edit, originalText: "invalid slice" }]), q);
});

test("R1 F-074 / R2 F-003: an eval merge never consumes comment trivia", () => {
  for (const q of [
    "index=demo | eval a=1 ```explain``` | eval b=a+1",
    "index=x | eval a=1 ```note``` | eval b=a+1",
    "index=x | eval a=1 | ```note``` eval b=a+1",
  ]) {
    const r = validate(q);
    assert.equal(safe(q, r.fixes!), q);
    assert.equal(applyFixes(q, r.fixes!).fixedSpl, q);
    const plain = q.replace(/```\w+``` /, "");
    assert.equal(safe(plain), plain.replace(" | eval b=", ", b="));
  }
});

test("R1 F-128: a manual projection replaces exactly the wildcard, never the following pipe", () => {
  const q = "index=demo | table *| stats count";
  const r = validate(q);
  const edit = r.fixes!.find((f) => f.ruleCode === "BEST007")!;
  assert.equal(edit.safe, false);
  assert.equal(edit.originalText, "*");
  assert.equal(edit.endOffset, q.lastIndexOf("|"));
  assert.equal(safe(q, [edit]), q);
  const manual = applyFixes(q, [edit]).fixedSpl;
  assert.ok(manual.endsWith("| stats count"));
  assert.deepEqual(validate(manual).ast!.commands.map((c) => c.name), ["search", "table", "stats"]);
  assert.equal(validate(q.replace("table *", "table host")).fixes!.some((f) => f.ruleCode === "BEST007"), false);
});

test("Zero-width default-join fixes require a matching revision, insertion anchor and one owner", () => {
  const q = "index=demo | join host [ search index=other | fields host ]";
  const edit = validate(q).fixes!.find((f) => f.ruleCode === "BEST002")!;
  assert.equal(edit.originalText, "");
  assert.ok(edit.safe && edit.anchor);
  assert.equal(safe(q, [edit]), q.replace("join host", "join type=inner host"));
  const stale = q.replace("demo", "more");
  assert.equal(safe(stale, [edit]), stale);
  assert.equal(safe(q, [{ ...edit, anchor: undefined }]), q);
  const conflict = applyFixes(q, [edit, { ...edit, id: "also-here" }], { onlySafe: true });
  assert.equal(conflict.fixedSpl, q);
  assert.deepEqual(conflict.skippedReasons!.map((r) => r.reason), ["overlap", "overlap"]);
  assert.equal(applyFixes(q, [edit, edit]).appliedIds.length, 0);
  const explicit = q.replace("join host", "join type=left host");
  assert.equal(validate(explicit).fixes!.some((f) => f.ruleCode === "BEST002"), false);
});

test("Revalidation proves the whole edit batch under the original profile and macro context", () => {
  const q = "`scope` | eval a=1 | eval b=a+1 | eval c=b+1 | table c";
  const context = { macros: parseMacrosConf("[scope]\ndefinition=index=demo") };
  const r = validate(q, { context, profile: "10.0", strict: true });
  const batch = r.fixes!.filter((f) => f.safe);
  assert.equal(batch.length, 2);
  const result = safe(q, batch);
  assert.equal(result, "`scope` | eval a=1, b=a+1, c=b+1 | table c");
  const again = validate(result, { context, profile: "10.0", strict: true });
  assert.deepEqual(again.errors, []);
  assert.deepEqual(again.lineage!.finalFields, r.lineage!.finalFields);
  assert.equal(again.fixes!.some((f) => f.safe), false);
  assert.equal(safe(q), q, "an unresolved macro must not receive an equivalence certificate");
  const broken = "index=x | eval a=lower(1,2) | eval b=a+1";
  assert.equal(validate(broken).is_valid, false);
  assert.equal(safe(broken), broken);
  const dynamic = "index=x | eval a=now() | eval b=a+1";
  assert.equal(safe(dynamic), dynamic);
});

test("Even manual edits cannot split UTF-16 pairs or CRLF, overlap, or write inside a macro", () => {
  const q = 'index=x | eval x="💡"\r\n| `name`';
  const edit = (startOffset: number, endOffset: number, id = "custom"): AutoFixEdit => ({
    id, ruleCode: "manual", title: "", description: "", safe: false, startOffset, endOffset,
    originalText: q.slice(startOffset, endOffset), replacement: "other", line: 1, column: startOffset + 1,
  });
  for (const off of [q.indexOf("💡"), q.indexOf("\r"), -1, q.length, 1.5]) {
    const outcome = applyFixes(q, [edit(off, off + 1)]);
    assert.equal(outcome.fixedSpl, q);
    assert.equal(outcome.skippedReasons![0]!.reason, "bounds");
  }
  const inner = q.indexOf("name");
  assert.equal(applyFixes(q, [edit(inner, inner + 1)]).skippedReasons![0]!.reason, "protected");
  const conflict = applyFixes(q, [edit(0, 4), edit(2, 5, "second")]);
  assert.equal(conflict.fixedSpl, q);
  assert.deepEqual(conflict.skippedReasons!.map((s) => s.reason), ["overlap", "overlap"]);
});

test("Only explicit, unambiguous and valid SPL wrappers can receive a safe removal", () => {
  const body = "index=demo | stats count";
  const q = "```spl\r\n" + body + "\r\n```";
  assert.equal(safe(q), body);
  for (const preview of [q.replace("spl", ""), q.replace("spl", "text"), q.replace("count", "")]) {
    const edits = validate(preview).fixes!;
    assert.ok(edits.some((e) => e.ruleCode === "SPL052" && !e.safe));
    assert.equal(safe(preview, edits), preview);
  }
});

test("A diagnosed missing pipe is still a preview, not a semantics-preserving edit", () => {
  const q = "index=x | bin _time span=1d\n sort -cc,test1";
  const r = validate(q);
  assert.ok(r.errors.some((e) => e.code === "SPL012"));
  assert.ok(r.fixes!.some((e) => e.ruleCode === "SPL012" && !e.safe));
  assert.equal(safe(q, r.fixes!), q);
  assert.equal(applyFixes(q, r.fixes!).fixedSpl, q.replace("sort", "| sort"));
});
