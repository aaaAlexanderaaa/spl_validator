// Role: Reconcile command settings, local instance caps, and surfaced optimization evidence.
import assert from "node:assert/strict";
import { test } from "node:test";
import { getDefaultLimitsConfText, validate, type ValidationResult } from "../src/index.js";

function capacity(r: ValidationResult, reasonId: string) {
  assert.equal(r.is_valid, true);
  const facts = r.warnings.filter(w => w.code.startsWith("LIM") && w.reasonId === reasonId);
  assert.equal(facts.length, 1);
  const { code, params } = facts[0];
  assert.ok(params);
  const matching = r.diagnostics!.filter(g => g.codes?.includes(code));
  assert.equal(matching.length, 1);
  assert.equal(matching[0].root.params?.limit, params.limit);
  return params;
}

for (const [id, spl, caps, limit] of [
  ["R1 F-136", "index=demo | join max=0 host [search index=aux | fields host]", {}, 50000],
  ["R1 F-137", "index=demo | join host [search index=aux | fields host]", { "join.subsearch_maxout": 120, "searchresults.maxresultrows": 60 }, 60],
  ["R2 F-104", "index=x | join max=0 host [search index=y | fields host]", {}, 50000],
  ["R2 F-105", "index=x | join host [search index=y | fields host]", { "join.subsearch_maxout": 70000, "searchresults.maxresultrows": 12000 }, 12000],
] as const) {
  test(id + " join max is not the right-side capacity", () => {
    const r = validate(spl, { context: { effectiveLimits: caps } });
    const params = capacity(r, "limit.join_subsearch");
    assert.equal(params.limit, limit);
    assert.equal(params.unit, "rows");
    assert.equal(params.source, limit === 50000 ? "join.subsearch_maxout" : "searchresults.maxresultrows");
    const opt = r.optimizations!.find(o => o.reasonId === "limit.join_subsearch");
    assert.equal(opt?.params?.limit, limit);
    assert.ok(r.diagnostics!.find(d => d.codes?.includes("LIMJOI"))?.codes?.includes(opt!.id));
    assert.equal(capacity(validate(spl, { context: { effectiveLimits: { "join.subsearch_maxout": 99 } } }),
      "limit.join_subsearch").limit, 99);
  });
}

for (const [id, spl, limit] of [
  ["R1 F-138", "index=demo | stats count BY host | appendcols [search index=aux]", 50000],
  ["R1 F-139", "index=demo | append maxout=8 [search index=aux]", 8],
  ["R2 F-106", "index=x | table host | appendcols [search index=y | table source]", 50000],
  ["R2 F-107", "index=x | append maxout=7 [search index=y]", 7],
  ["R2 F-108", "index=x | append [search index=y]", 50000],
] as const) {
  test(id + " append family uses command maxout, not generic subsearch settings", () => {
    const r = validate(spl, { context: { effectiveLimits: { "subsearch.maxout": 4 } } });
    const params = capacity(r, "limit.append");
    assert.equal(params.limit, limit);
    assert.equal(params.source, limit === 50000 ? "command" : "maxout");
    assert.equal(params.conflict, undefined);
    assert.ok(!r.warnings.some(w => w.reasonId === "limit.subsearch"));
    assert.equal(r.optimizations!.find(o => o.reasonId === "limit.append")?.params?.limit, limit);
    assert.doesNotMatch(getDefaultLimitsConfText(), /^\[append(cols)?\]$/m);
  });
}

test("R1 F-147 nesting depth, not the number of sibling branches", () => {
  const options = { context: { effectiveLimits: { "search.max_subsearch_depth": 1 } } };
  const fact = capacity(validate("index=demo [search index=aux [search index=aux2 | fields host] | fields host]", options), "limit.subsearch_depth");
  assert.equal(fact.requested, 2);
  assert.equal(fact.limit, 1);
  const siblings = validate("index=x [ search index=a | fields host ] [ search index=b | fields host ]", options);
  assert.ok(!siblings.warnings.some(w => w.code === "LIMDEP"));
});

for (const [id, spl, limit] of [
  ["R1 F-149", "| makeresults count=6", 5],
  ["R2 F-109", "| makeresults count=50001", 50000],
] as const) {
  test(id + " makeresults warns only when count exceeds the instance cap", () => {
    const options = limit === 5 ? { context: { effectiveLimits: { "makeresults.maxresultrows": 5 } } } : {};
    const fact = capacity(validate(spl, options), "limit.makeresults");
    assert.equal(fact.limit, limit);
    assert.equal(fact.requested, limit + 1);
    assert.ok(!validate("| makeresults count=" + limit, options).warnings.some(w => w.code === "LIMMAK"));
    const inherited = validate("| makeresults count=3", {
      context: { confLayers: { limits: { localText: "[searchresults]\nmaxresultrows=2" } } },
    });
    assert.equal(capacity(inherited, "limit.makeresults").limit, 2);
  });
}

test("R1 F-150 SPL text budget uses UTF-8 bytes but points to UTF-16 positions", () => {
  const options = { context: { effectiveLimits: { "default.max_search_string_size": 8 } } };
  const ascii = validate("index=demo", options);
  assert.equal(capacity(ascii, "limit.search_bytes").requested, 10);
  const query = 'a="🔵界"';
  const multi = validate(query, options);
  assert.equal(capacity(multi, "limit.search_bytes").requested, 11);
  assert.equal(multi.warnings.find(w => w.code === "LIMBYT")?.end.offset, query.length);
  assert.ok(!validate(query).warnings.some(w => w.code === "LIMBYT"));
  assert.ok(!validate("index=xy", options).warnings.some(w => w.code === "LIMBYT"));
});

test("An unresolved subsearch cap preserves conflicting official references until locally configured", () => {
  const spl = "index=x [ search index=y | fields host ]";
  const unresolved = capacity(validate(spl), "limit.subsearch");
  assert.equal(unresolved.limit, 10000);
  assert.equal(unresolved.conflict, 100);
  for (const limit of [73, 100, 10000]) {
    const local = validate(spl, { context: { confLayers: { limits: { localText: "[subsearch]\nmaxout=" + limit } } } });
    const fact = capacity(local, "limit.subsearch");
    assert.equal(fact.limit, limit);
    assert.equal(fact.conflict, undefined);
  }
});
