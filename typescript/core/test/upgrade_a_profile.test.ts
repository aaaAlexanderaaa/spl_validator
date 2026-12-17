// Role: Exercise the public classic registry, profile, diagnostics and package contracts.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  buildValidationJsonDict, createRegistry, DEFAULT_REGISTRY, getDefaultLimitsConfText,
  OUTPUT_JSON_SCHEMA_VERSION, PACKAGE_VERSION, profileLimits, resolveConfLayers, validate,
} from "../src/index.js";

for (const [id, spl, wrong] of [
  ["R1 F-038", "| makeresults | eval v=json_extract(\"123\")", "json_extract()"],
  ["R1 F-039", "| makeresults | eval v=json_extract_exact(json_object(\"a\",1,\"b\",2),\"a\",\"b\")", "json_extract_exact()"],
  ["R1 F-040", "| makeresults | eval v=json_array_to_mv(json_array(\"x\"),true())", 'json_array_to_mv(json_array("x"),true(),false())'],
  ["R2 F-024", "| makeresults | eval v=json_array_to_mv(json_array(\"a\"),true())", "json_array_to_mv()"],
  ["R2 F-025", "index=x | eval v=json_extract(_raw)", "json_extract()"],
  ["R2 F-026", "index=x | eval v=json_extract_exact(_raw,\"a\",\"b\")", "json_extract_exact()"],
]) {
  test(id + " supported JSON arity, with out-of-domain control", () => {
    const r = validate(spl);
    assert.deepEqual(r.errors, []);
    assert.ok(r.lineage!.finalFields.includes("v"));
    assert.deepEqual(validate("index=x | eval v=" + wrong).errors.map(e => e.code), ["SPL020"]);
  });
}

for (const [id, spl, fixed] of [
  ["R1 F-041", "index=demo | eval v=spath(_raw)", 'index=demo | eval v=spath(_raw,"p")'],
  ["R1 F-042", "index=demo | eval v=mvmap(tags,tags,1)", "index=demo | eval v=mvmap(tags,tags)"],
  ["R2 F-023", "index=x | eval y=mvmap(a,b,c)", "index=x | eval y=mvmap(a,b)"],
]) {
  test(id + " reject incomplete/excess arguments", () => {
    assert.deepEqual(validate(spl).errors.map(e => e.reasonId), ["function.arity"]);
    assert.equal(validate(fixed).is_valid, true);
    assert.equal(validate("index=demo | spath").is_valid, true);
  });
}

for (const [id, spl, field] of [
  ["R1 F-167", "index=demo | stats perc99.95(score) AS p", "score"],
  ["R2 F-049", "index=x | stats perc99.95(n) AS p", "n"],
]) {
  test(id + " fractional percentile is one qualified aggregate", () => {
    for (const prefix of ["perc", "p", "exactperc", "upperperc"]) {
      for (const profile of ["10.4.4", "10.0"] as const) {
        const r = validate(spl.replace("perc", prefix), { profile });
        assert.deepEqual(r.errors, []);
        assert.deepEqual(r.ast!.commands[1].aggregations.map(a => [a.function, a.agg_field, a.alias]),
          [[prefix + "99.95", field, "p"]]);
        assert.deepEqual(r.lineage!.stages[1].reads, [field]);
        assert.deepEqual(r.lineage!.finalFields, ["p"]);
        assert.equal(r.profile, profile);
        assert.ok(r.diagnostics!.every(d => d.root.profile === profile));
      }
      assert.equal(validate(spl.replace("perc99.95", prefix + "100.1")).is_valid, false);
    }
  });
}

test("R1 F-168 tstats signature, command AST and grouping retain fillnull_value", () => {
  const def = DEFAULT_REGISTRY.getCommand("tstats")!;
  assert.equal(def.optional_args.fillnull_value, "str");
  const r = validate("| tstats fillnull_value=missing count BY host");
  assert.deepEqual(r.errors, []);
  assert.equal(r.ast!.commands[0].options.fillnull_value, "missing");
  assert.deepEqual(r.lineage!.stages[0].reads, ["host"]);
  assert.deepEqual(r.lineage!.finalFields, ["host", "count"]);
});

test("R1 F-165 recursively immutable command and function metadata; no Set mutation channel", () => {
  const reg = DEFAULT_REGISTRY;
  const def = reg.getCommand("stats")!;
  for (const object of [reg, reg.commands, reg.functions, def, def.clauses, def.optional_args, def.required_args,
    reg.getFunction("sum", "stats")!, reg.enabledPackNames, reg.generatingCommands]) {
    assert.ok(Object.isFrozen(object));
  }
  assert.equal("add" in reg.generatingCommands, false);
  reg.generatingCommands.forEach((_value, _key, view) => assert.equal(view, reg.generatingCommands));
  assert.deepEqual(validate("index=demo | stats sum(size) AS total").lineage!.finalFields, ["total"]);
});

test("R2 F-117 custom pack is detached from caller memory; defaults do not bleed across requests", () => {
  const custom = { type: "generating", optional_args: { mode: "str" }, clauses: ["BY"], required_args: ["q"] };
  const registry = createRegistry({ customPacks: [{ name: "demo", commands: { records: custom } }] });
  custom.clauses[0] = "WHERE";
  custom.optional_args.mode = "int";
  const def = registry.getCommand("records")!;
  assert.equal(def.clauses[0], "BY");
  assert.equal(def.optional_args.mode, "str");
  assert.ok(Object.isFrozen(def) && Object.isFrozen(def.clauses) && Object.isFrozen(def.optional_args));
  assert.equal(createRegistry().getCommand("records"), undefined);
  assert.equal(DEFAULT_REGISTRY.getCommand("records"), undefined);
  assert.deepEqual(validate("index=x | stats count AS total", { registry }).lineage!.finalFields, ["total"]);
  assert.deepEqual(validate("index=x | stats count AS total").lineage!.finalFields, ["total"]);
});

test("R1 F-166 package version and protocol version are distinct contracts", () => {
  const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  const json = buildValidationJsonDict(validate("| makeresults | eval p=json_object(\"a\",1)"));
  assert.equal(PACKAGE_VERSION, pkg.version);
  assert.equal(json.package_version, "1.2.0");
  assert.equal(json.output_schema_version, OUTPUT_JSON_SCHEMA_VERSION);
  assert.equal(OUTPUT_JSON_SCHEMA_VERSION, "1.0");
  assert.equal(json.profile, "10.4.4");
});

test("R1 F-169 both typed overloads honor the same explicit warning selection", () => {
  const r = validate("index=demo | eval z=missing");
  const all = buildValidationJsonDict(r, { warningGroups: "all" });
  assert.deepEqual(all, buildValidationJsonDict(r, r.ast!, { warningGroups: "all" }));
  assert.deepEqual(all, buildValidationJsonDict(r, null, { warningGroups: "all" }));
  assert.ok((all.warnings as { code: string }[]).some(w => w.code === "FLD001"));
  assert.ok(!(buildValidationJsonDict(r).warnings as { code: string }[]).some(w => w.code === "FLD001"));
});

test("Classic 10.4.4 settings are independent of the archived inventory", () => {
  assert.equal(DEFAULT_REGISTRY.profile, "10.4.4");
  assert.equal(DEFAULT_REGISTRY.dialect, "classic");
  const current = profileLimits();
  assert.equal(current["search.max_macro_depth"], 100);
  assert.equal(current["search.max_subsearch_depth"], 8);
  assert.equal(current["lookup.indexed_csv_include_underscore_key_field"], 1);
  assert.equal(current["search.field_filters"], 1);
  assert.equal(current["search_optimization::set_required_fields.foreach"], 1);
  assert.equal(current["inputlookup.kv_chunk_size"], 50000);
  assert.equal(current["inputlookup.inputlookup_cursor"], 0);
  assert.equal(current["inputlookup.inputlookup_prefetch"], 0);
  assert.equal(current["default.max_search_string_size"], 0);
  assert.equal(profileLimits("10.0")["default.max_search_string_size"], undefined);
  const localText = "[lookup]\nindexed_csv_include_underscore_key_field = false\n[default]\nmax_search_string_size=1KB";
  const { effectiveLimits } = resolveConfLayers({ limits: { localText } });
  assert.equal(effectiveLimits["lookup.indexed_csv_include_underscore_key_field"], 0);
  assert.equal(effectiveLimits["default.max_search_string_size"], 1024);
  assert.doesNotMatch(getDefaultLimitsConfText(), /^\[(?:append|appendcols|transaction)\]$/m);
});
