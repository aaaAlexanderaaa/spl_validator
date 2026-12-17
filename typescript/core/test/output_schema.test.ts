// Role: Unit tests for eval JSON constructor expansion, path mutations, branch merging, lineage pruning, and safety bounds.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  analyzeOutputSchema,
  buildValidationJsonDict,
  parseMacrosConf,
  validate,
} from "../src/index.js";

describe("eval JSON constructor expansion and final output schema inference", () => {
  it("1. expands json_object literals/fields and distinguishes single-quoted field refs from double-quoted strings", () => {
    const spl = [
      "index=sec sourcetype=auth",
      `| eval payload = json_object("a", 1, "b", src_ip, "c", "high", "host", 'event.host', "flag", true(), "neg", -5, "empty", null())`,
      "| table payload",
    ].join("\n");
    const res = validate(spl, { strict: false });
    assert.equal(res.errors.length, 0);
    assert.ok(res.outputSchema);
    assert.deepEqual(
      res.outputSchema.fields.map((f) => f.field),
      ["payload"],
    );
    assert.equal(res.outputSchema.jsonFields.length, 1);

    const payload = res.outputSchema.jsonFields[0]!;
    assert.equal(payload.isJson, true);
    assert.equal(payload.schema?.kind, "object");
    if (payload.schema?.kind === "object") {
      const byKey = new Map(payload.schema.properties.map((p) => [p.key, p.value]));
      assert.deepEqual(byKey.get("a"), { kind: "literal", valueType: "number", value: 1 });
      assert.equal(byKey.get("b")?.kind, "field");
      const b = byKey.get("b");
      if (b?.kind === "field") assert.equal(b.field, "src_ip");
      assert.deepEqual(byKey.get("c"), { kind: "literal", valueType: "string", value: "high" });
      assert.equal(byKey.get("host")?.kind, "field", "single-quoted 'event.host' must be a field reference");
      const host = byKey.get("host");
      if (host?.kind === "field") assert.equal(host.field, "event.host");
      assert.deepEqual(byKey.get("flag"), { kind: "literal", valueType: "boolean", value: true });
      assert.deepEqual(byKey.get("neg"), { kind: "literal", valueType: "number", value: -5 });
      assert.deepEqual(byKey.get("empty"), { kind: "literal", valueType: "null", value: null });
    }

    const flat = new Map(payload.flattenedKeys.map((k) => [k.path, k]));
    assert.deepEqual(flat.get("payload.b")?.refs, ["src_ip"]);
    assert.deepEqual(flat.get("payload.host")?.refs, ["event.host"]);
    assert.equal(flat.get("payload.c")?.literalValue, "high");
  });

  it("2. expands nested json_object, json_array, and mv_to_json_array (1 or 2 args)", () => {
    const spl = [
      "index=sec",
      '| eval alert = json_object("actor", json_object("user", User, "ips", mv_to_json_array(src_ips, true())), "tags", json_array("prod", severity, json_object("code", err_code)))',
      "| table alert",
    ].join("\n");
    const res = validate(spl, { strict: true });
    assert.equal(res.errors.length, 0, res.errors.map((e) => e.message).join("; "));

    const alert = res.outputSchema?.jsonFields[0];
    assert.ok(alert && alert.schema?.kind === "object");
    const flatByPath = new Map(alert.flattenedKeys.map((k) => [k.path, k]));
    assert.equal(flatByPath.get("alert.actor.user")?.valueKind, "field");
    assert.deepEqual(flatByPath.get("alert.actor.user")?.refs, ["User"]);
    assert.equal(flatByPath.get("alert.actor.ips[]")?.valueKind, "field");
    assert.deepEqual(flatByPath.get("alert.actor.ips[]")?.refs, ["src_ips"]);
    assert.equal(flatByPath.get("alert.tags[].code")?.valueKind, "field");
    assert.deepEqual(flatByPath.get("alert.tags[].code")?.refs, ["err_code"]);
    assert.deepEqual(flatByPath.get("alert.tags[]")?.refs, ["severity"]);
  });

  it("3. chains variables across eval assignments/stages with viaField and clears stale schema on overwrite", () => {
    const spl = [
      "index=sec",
      '| eval actor = json_object("user", User, "ip", src_ip)',
      '| eval payload = json_object("actor", actor, "severity", "high")',
      '| eval actor = "plain_text"',
      "| table actor payload",
    ].join("\n");
    const res = validate(spl);
    assert.equal(res.errors.length, 0);
    assert.ok(res.outputSchema);

    const actorField = res.outputSchema.fields.find((f) => f.field === "actor");
    assert.equal(actorField?.isJson, false, "overwritten variable must not retain stale JSON schema");
    assert.equal(actorField?.schema, undefined);
    assert.deepEqual(actorField?.flattenedKeys, []);

    const payloadField = res.outputSchema.fields.find((f) => f.field === "payload");
    assert.equal(payloadField?.isJson, true);
    assert.equal(payloadField?.schema?.kind, "object");
    if (payloadField?.schema?.kind === "object") {
      const actorProp = payloadField.schema.properties.find((p) => p.key === "actor");
      assert.equal(actorProp?.value.kind, "object");
      if (actorProp?.value.kind === "object") {
        assert.equal(actorProp.value.viaField, "actor");
        assert.deepEqual(
          actorProp.value.properties.map((p) => p.key),
          ["user", "ip"],
        );
      }
    }
    const paths = res.outputSchema.allFlattenedPaths.map((p) => p.path);
    assert.deepEqual(paths, ["payload.actor.user", "payload.actor.ip", "payload.severity"]);
  });

  it("4. handles json_set (dot paths), json_set_exact (literal dotted key), json_delete, json_append, and json_extend immutably", () => {
    const spl = [
      "index=sec",
      '| eval base = json_object("keep", 1, "temp", "dropme", "meta", json_object("old", 1), "tags", json_array("a"))',
      '| eval updated = json_set(base, "meta.env", "prod", "meta.owner", owner_name)',
      '| eval updated = json_set_exact(updated, "system.host.name", host)',
      '| eval updated = json_delete(updated, "temp", "meta.old")',
      '| eval updated = json_append(updated, "tags", extra_tag)',
      '| eval updated = json_extend(updated, "tags", mv_to_json_array(more_tags))',
      "| table base updated",
    ].join("\n");
    const res = validate(spl, { strict: true });
    assert.equal(res.errors.length, 0, res.errors.map((e) => e.message).join("; "));

    const base = res.outputSchema?.jsonFields.find((f) => f.field === "base");
    const updated = res.outputSchema?.jsonFields.find((f) => f.field === "updated");
    assert.ok(base && updated);

    // Original base remains untouched (immutable cloning)
    const basePaths = base.flattenedKeys.map((k) => k.path);
    assert.ok(basePaths.includes("base.temp"), "base must keep temp after updated deletes it");
    assert.ok(basePaths.includes("base.meta.old"), "base must keep meta.old after updated deletes it");
    assert.ok(!basePaths.includes("base.meta.env"), "base must not receive updated's json_set path");

    // Updated has nested dot paths, exact dotted key, deletions, and appended/extended array
    assert.equal(updated.schema?.kind, "object");
    if (updated.schema?.kind === "object") {
      const topKeys = updated.schema.properties.map((p) => p.key);
      assert.ok(!topKeys.includes("temp"), "temp should be deleted");
      assert.ok(topKeys.includes("system.host.name"), "json_set_exact must keep literal dotted top-level key");
      const meta = updated.schema.properties.find((p) => p.key === "meta")?.value;
      assert.equal(meta?.kind, "object");
      if (meta?.kind === "object") {
        assert.deepEqual(
          meta.properties.map((p) => p.key),
          ["env", "owner"],
        );
      }
      const tags = updated.schema.properties.find((p) => p.key === "tags")?.value;
      assert.equal(tags?.kind, "array");
      if (tags?.kind === "array") {
        assert.equal(tags.homogeneous, true);
        assert.equal(tags.items.length, 3);
      }
    }

    const updatedFlat = new Map(updated.flattenedKeys.map((k) => [k.path, k]));
    assert.equal(updatedFlat.get("updated.system.host.name")?.leafKey, "system.host.name");
    assert.equal(updatedFlat.get("updated.meta.env")?.literalValue, "prod");
    assert.deepEqual(updatedFlat.get("updated.meta.owner")?.refs, ["owner_name"]);
    assert.deepEqual(updatedFlat.get("updated.tags[]")?.refs, ["extra_tag", "more_tags"]);
  });

  it("5. merges if/case/coalesce object branches with optional flags and degrades dynamic keys and odd arguments safely", () => {
    const spl = [
      "index=sec",
      '| eval branched = if(sev=="high", json_object("id", event_id, "reason", "critical"), json_object("id", event_id, "note", detail))',
      '| eval cased = case(a==1, json_object("k", 1, "onlyA", x), b==2, json_object("k", 2, "onlyB", y))',
      '| eval mixed = json_object("level", if(score > 80, "high", "low"), dyn_key, val_field, "dangling_key")',
      '| eval coal = coalesce(null(), json_object("ok", 1))',
      "| table branched cased mixed coal",
    ].join("\n");
    const res = validate(spl, { strict: false });
    assert.ok(res.outputSchema);

    const branched = res.outputSchema.jsonFields.find((f) => f.field === "branched");
    assert.equal(branched?.schema?.kind, "object");
    if (branched?.schema?.kind === "object") {
      const propMap = new Map(branched.schema.properties.map((p) => [p.key, p]));
      assert.equal(propMap.get("id")?.optional, undefined, "shared key across all branches is required");
      assert.equal(propMap.get("reason")?.optional, true);
      assert.equal(propMap.get("note")?.optional, true);
    }

    const cased = res.outputSchema.jsonFields.find((f) => f.field === "cased");
    assert.equal(cased?.schema?.kind, "object");
    if (cased?.schema?.kind === "object") {
      const kProp = cased.schema.properties.find((p) => p.key === "k");
      assert.equal(kProp?.optional, undefined);
      assert.equal(kProp?.value.kind, "union");
      assert.equal(cased.schema.properties.find((p) => p.key === "onlyA")?.optional, true);
      assert.equal(cased.schema.properties.find((p) => p.key === "onlyB")?.optional, true);
    }

    const mixed = res.outputSchema.jsonFields.find((f) => f.field === "mixed");
    assert.equal(mixed?.schema?.kind, "object");
    if (mixed?.schema?.kind === "object") {
      assert.equal(mixed.schema.hasDynamicKeys, true);
      const level = mixed.schema.properties.find((p) => p.key === "level")?.value;
      assert.equal(level?.kind, "expr");
      if (level?.kind === "expr") assert.deepEqual(level.refs, ["score"]);

      const dyn = mixed.schema.properties.find((p) => p.dynamic);
      assert.equal(dyn?.key, "dyn_key");
      assert.equal(dyn?.value.kind, "field");

      const dangling = mixed.schema.properties.find((p) => p.key === "dangling_key");
      assert.equal(dangling?.value.kind, "unknown");
    }

    const coal = res.outputSchema.jsonFields.find((f) => f.field === "coal");
    assert.equal(coal?.schema?.kind, "object");

    // Static json("{...}") parsing, single-quoted field chaining, and object|null conditional branch
    const extraSpl = [
      "index=sec",
      `| eval 'alert.base' = json("{\\"env\\":\\"prod\\",\\"ver\\":2}")`,
      `| eval out = json_object("base", 'alert.base', "opt", if(flag==1, json_object("k", src_ip), null()), 'dyn_k', 1)`,
      "| table out",
    ].join("\n");
    const extraRes = validate(extraSpl);
    const outField = extraRes.outputSchema?.jsonFields[0];
    assert.ok(outField && outField.schema?.kind === "object");
    const extraFlat = new Map(outField.flattenedKeys.map((k) => [k.path, k]));
    assert.equal(extraFlat.get("out.base.env")?.literalValue, "prod");
    assert.equal(extraFlat.get("out.base.ver")?.literalValue, 2);
    assert.equal(extraFlat.get("out.opt.k")?.optional, true);
    assert.deepEqual(extraFlat.get("out.opt.k")?.refs, ["src_ip"]);
    assert.equal(extraFlat.get("out.'dyn_k'")?.dynamic, true);
  });

  it("6. migrates schemas through rename, prunes via fields - / table / stats, and wraps stats values()/first() and tojson", () => {
    const spl = [
      "index=sec",
      '| eval tmp = json_object("x", 1), payload = json_object("ip", src_ip, "sev", "high")',
      "| rename payload AS alert_json",
      "| fields - tmp",
      "| stats values(alert_json) AS payloads, first(alert_json) AS sample_alert, count BY host",
    ].join("\n");
    const res = validate(spl, { strict: true });
    assert.equal(res.errors.length, 0, res.errors.map((e) => e.message).join("; "));
    assert.ok(res.outputSchema);

    assert.deepEqual(
      res.outputSchema.fields.map((f) => f.field),
      res.lineage!.finalFields,
      "outputSchema.fields order must align with lineage.finalFields",
    );
    assert.equal(res.outputSchema.fields.some((f) => f.field === "tmp" || f.field === "payload"), false);

    const payloads = res.outputSchema.jsonFields.find((f) => f.field === "payloads");
    assert.equal(payloads?.schema?.kind, "array");
    if (payloads?.schema?.kind === "array") {
      assert.equal(payloads.schema.homogeneous, true);
      assert.equal(payloads.schema.items[0]?.kind, "object");
      if (payloads.schema.items[0]?.kind === "object") {
        assert.equal(payloads.schema.items[0].viaField, "alert_json");
      }
    }
    assert.ok(payloads?.flattenedKeys.some((k) => k.path === "payloads[].ip" && k.refs[0] === "src_ip"));

    const sample = res.outputSchema.jsonFields.find((f) => f.field === "sample_alert");
    assert.equal(sample?.schema?.kind, "object");
    assert.ok(sample?.flattenedKeys.some((k) => k.path === "sample_alert.sev" && k.literalValue === "high"));

    // Also verify tojson command support
    const tojsonRes = validate("index=sec | eval meta = json_object(\"env\", \"prod\") | tojson src_ip json(meta) output_field=record | table record");
    const rec = tojsonRes.outputSchema?.jsonFields.find((f) => f.field === "record");
    assert.ok(rec && rec.schema?.kind === "object");
    assert.ok(rec.flattenedKeys.some((k) => k.path === "record.src_ip"));
    assert.ok(rec.flattenedKeys.some((k) => k.path === "record.meta.env" && k.literalValue === "prod"));
  });

  it("7. guards against self-reference cycles, deep nesting, exponential fanout, and unexpanded macros with span remapping", () => {
    // Self-reference & exponential blowup guard
    const selfRefLines = ['index=sec', '| eval a = json_object("k", src_ip)'];
    for (let i = 0; i < 20; i++) {
      selfRefLines.push('| eval a = json_set(a, "l", a, "r", a)');
    }
    selfRefLines.push("| table a");
    const selfRes = validate(selfRefLines.join("\n"));
    assert.ok(selfRes.outputSchema);
    const aField = selfRes.outputSchema.jsonFields.find((f) => f.field === "a");
    assert.ok(aField && aField.schema?.kind === "object");
    assert.ok(aField.flattenedKeys.length > 0);

    // Unexpanded macro in pipeline and inside eval must never crash
    const macroSpl = [
      "`unknown_source_macro`",
      '| eval payload = json_object("ip", src_ip, "extra", `unexpanded_arg`)',
      "| table payload",
    ].join("\n");
    const unexpandedRes = validate(macroSpl, { strict: false });
    assert.ok(unexpandedRes.outputSchema);
    const macPayload = unexpandedRes.outputSchema.jsonFields.find((f) => f.field === "payload");
    assert.ok(macPayload && macPayload.schema?.kind === "object");

    // Expanded macro remaps outputSchema field/property spans back to original SPL
    const macros = parseMacrosConf('[build_payload]\ndefinition = eval payload = json_object("ip", src_ip, "sev", "high")\n');
    const expandedSpl = "index=sec\n| `build_payload`\n| table payload";
    const expandedRes = validate(expandedSpl, { context: { macros } });
    const expPayload = expandedRes.outputSchema?.jsonFields.find((f) => f.field === "payload");
    assert.ok(expPayload);
    assert.equal(expPayload.start?.line, 2, "expanded macro outputSchema span should remap to original call line");

    // Standalone analyzeOutputSchema & buildValidationJsonDict integration
    const standalone = analyzeOutputSchema(expandedRes.ast!, expandedRes._lexSpl!);
    assert.equal(standalone.jsonFields.length, 1);
    const dict = buildValidationJsonDict(expandedRes, expandedRes.ast);
    assert.ok(dict.output_schema, "JSON payload includes output_schema when JSON output fields exist");
  });
});
