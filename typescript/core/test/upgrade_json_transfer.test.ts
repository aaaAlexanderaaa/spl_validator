// Role: Shared transfer regressions across lineage, JSON exposure, projections and scoped branches.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { analyzeOutputSchema, validate } from "../src/index.js";
import type { ProjectContext } from "../src/index.js";

function check(spl: string, context?: ProjectContext) {
  const result = validate(spl, { context });
  assert.equal(result.is_valid, true, spl + ": " + result.errors.map((e) => e.message).join("; "));
  const { outputSchema: schema, lineage, ast } = result;
  assert.ok(ast && schema && lineage);
  assert.ok(!schema.partialReasons?.includes("schema_incomplete"));
  assert.deepEqual(schema.fields.map((f) => f.field), lineage.finalFields);
  assert.ok(schema.allFlattenedPaths.every((p) => lineage.finalFields.includes(p.rootField)));
  const standalone = analyzeOutputSchema(ast, result._lexSpl ?? spl, { context });
  assert.deepEqual(standalone.allFlattenedPaths, schema.allFlattenedPaths);
  const paths = schema.allFlattenedPaths.map((p) => p.path);
  return { schema, lineage, paths };
}

describe("type-aware tojson", () => {
  it("R1 F-114 / R2 F-082: string conversion and default none do not re-parse a JSON string", () => {
    for (const [source, field, out] of [["index=demo", "p", "z"], ["| makeresults", "j", "out"]]) {
      const base = source + " | eval " + field + '=json_object("a",1) | tojson ';
      const end = " output_field=" + out + " | table " + out;
      const result = check(base + "str(" + field + ")" + end);
      const path = out + "." + field;
      assert.deepEqual(result.paths, [path]);
      assert.deepEqual(result.schema.allFlattenedPaths[0]?.refs, [field]);
      assert.deepEqual(check(base + "none(" + field + ")" + end).paths, [path]);
      assert.deepEqual(check(base + field + end).paths, [path]);
      assert.deepEqual(check(base + "json(" + field + ")" + end).paths, [path + ".a"]);
      assert.deepEqual(check(base + "auto(" + field + ")" + end).paths, [path + ".a"]);
      assert.deepEqual(check(base + field + " default_type=json" + end).paths, [path + ".a"]);
      assert.deepEqual(check(base + "str(" + field + ") default_type=json" + end).paths, [path]);
    }
  });

  it("R1 F-115 / R2 F-052: wildcard inputs, output registration and schema share a selection", () => {
    const wild = check('index=demo | eval data=json_object("k",1) | tojson data* output_field=z');
    assert.ok(wild.lineage.stages.at(-1)?.reads.includes("data"));
    assert.ok(wild.lineage.edges.some((e) => e.fromField === "data" && e.toField === "z"));
    assert.deepEqual(wild.paths, ["data.k", "z.data"]);
    assert.ok(!wild.paths.includes("z.data*"));
    const closed = check("index=x | tojson output_field=out | table out", { schemaFields: ["host", "source"] });
    assert.deepEqual(closed.lineage.finalFields, ["out"]);
    assert.ok(closed.paths.includes("out.host") && closed.paths.includes("out.source"));
    assert.ok(!closed.paths.includes("out._time"));
    const internal = check("| makeresults | tojson include_internal=true output_field=z | table z");
    assert.deepEqual(internal.paths, ["z._time"]);
  });

  it("a known invalid tojson value is omitted or serialized as literal null by fill_null", () => {
    const prefix = '| makeresults | eval v="not JSON" | tojson json(v) output_field=z';
    assert.deepEqual(check(prefix + " | table z").paths, []);
    const filled = check(prefix + " fill_null=true | table z");
    assert.deepEqual(filled.paths, ["z.v"]);
    assert.equal(filled.schema.allFlattenedPaths[0]?.literalValue, null);
  });

  it("tojson converts each multivalue element before wrapping the JSON array", () => {
    const prefix = '| makeresults | eval j=json_object("k",3) | stats list(j) AS many | tojson ';
    const suffix = " output_field=payload | table payload";
    const json = check(prefix + "json(many)" + suffix);
    assert.deepEqual(json.paths, ["payload.many[].k"]);
    assert.ok(!json.schema.jsonFields[0]?.multivalue);
    assert.deepEqual(check(prefix + "str(many)" + suffix).paths, ["payload.many[]"]);
  });
});

describe("field effects and certainty", () => {
  it("R1 F-116 / R2 F-084: wildcard renames migrate structure without leaving the old name", () => {
    const a = check('index=demo | eval pre_x=json_object("a",1) | rename pre_* AS post_*');
    assert.deepEqual(a.paths, ["post_x.a"]);
    assert.ok(!a.lineage.finalFields.includes("pre_x"));
    const b = check('| makeresults | eval j1=json_object("a",1) | rename j* AS k*');
    assert.deepEqual(b.paths, ["k1.a"]);
    assert.ok(!b.lineage.finalFields.includes("j1"));
  });

  it("R1 F-117 / R2 F-086: table expands a pattern rather than inventing a literal pattern column", () => {
    const a = check('index=demo | eval pre_x=json_object("k",1) | table pre_*');
    assert.deepEqual(a.paths, ["pre_x.k"]);
    assert.deepEqual(a.lineage.finalFields, ["pre_x"]);
    const b = check('| makeresults | eval j1=json_object("a",1) | table j*');
    assert.deepEqual(b.paths, ["j1.a"]);
    assert.deepEqual(b.lineage.finalFields, ["j1"]);
  });

  it("R1 F-118 / R2 F-085: excluded patterns remove both active fields and schemas", () => {
    const a = check('index=demo | eval p=json_object("k",1) | fields - p*');
    assert.ok(!a.lineage.finalFields.includes("p"));
    assert.deepEqual(a.paths, []);
    const b = check('| makeresults | eval j1=json_object("a",1) | fields - j*');
    assert.deepEqual(b.lineage.finalFields, ["_time"]);
    assert.deepEqual(b.paths, []);
    assert.deepEqual(check('| makeresults | eval j1=json_object("a",1) | fields - other*').paths, ["j1.a"]);
  });

  it("R1 F-119 / R2 F-083: OUTPUTNEW preserves existing values; OUTPUT invalidates them", () => {
    const a = 'index=demo | eval p=json_object("a",1) | lookup catalog host OUTPUTNEW p | table p';
    assert.deepEqual(check(a).paths, ["p.a"]);
    assert.deepEqual(check(a.replace("OUTPUTNEW", "OUTPUT")).paths, []);
    const b = 'index=x | eval j=json_object("v",1) | lookup demo host OUTPUTNEW color AS j | table j';
    const context = { lookups: { demo: { name: "demo", fields: ["host", "color"] } } };
    assert.deepEqual(check(b, context).paths, ["j.v"]);
    assert.deepEqual(check(b.replace("OUTPUTNEW", "OUTPUT"), context).paths, []);
  });

  it("R1 F-120: mvexpand unwraps only the multivalue layer, never a JSON array", () => {
    const stats = 'index=demo | eval p=json_object("a",1) | stats values(p) AS ps';
    const before = check(stats);
    assert.deepEqual(before.paths, ["ps[].a"]);
    assert.equal(before.schema.jsonFields[0]?.multivalue, true);
    const after = check(stats + " | mvexpand ps");
    assert.deepEqual(after.paths, ["ps.a"]);
    assert.ok(!after.schema.jsonFields[0]?.multivalue);
    const array = check('index=demo | eval ps=json_array(json_object("a",1)) | mvexpand ps');
    assert.deepEqual(array.paths, ["ps[].a"]);
    assert.ok(!array.schema.jsonFields[0]?.multivalue);
    const both = check('index=demo | eval p=json_array(json_object("a",1)) | stats list(p) AS ps | mvexpand ps');
    assert.deepEqual(both.paths, ["ps[].a"]);
  });

  it("R1 F-121 / R1 F-122: splitting clears an object, grouping by its value does not", () => {
    const split = check('index=demo | eval p=json_object("x",1) | makemv delim=":" p');
    assert.deepEqual(split.paths, []);
    assert.equal(split.schema.fields.find((f) => f.field === "p")?.multivalue, true);
    const top = check('index=demo | eval p=json_object("a",1) | top p');
    assert.deepEqual(top.paths, ["p.a"]);
    assert.ok(top.lineage.finalFields.includes("count"));
    assert.deepEqual(check('index=demo | eval p=json_object("a",1) | top host').paths, []);
  });

  it("R1 F-123 / R2 F-088 / R1 F-156 / R2 F-089: opacity propagates source, not false certainty", () => {
    const macro = (name: string) => String.fromCharCode(96) + name + String.fromCharCode(96);
    const probes = [
      ["index=demo", "p", "n", macro("m")], ["index=x", "j", "a", macro("demo")],
      ["index=demo", "data", "k", "custom"], ["index=x", "j", "a", "demo_custom"],
    ];
    for (const [prefix, field, key, step] of probes) {
      const before = prefix + " | eval " + field + '=json_object("' + key + '",1) | ';
      const after = "table " + field;
      const { schema, paths } = check(before + step + " | " + after);
      assert.deepEqual(paths, [field + "." + key]);
      assert.equal(schema.allFlattenedPaths[0]?.optional, true);
      assert.equal(schema.jsonFields[0]?.presence, "unknown");
      assert.ok(schema.jsonFields[0]?.partialReasons?.some((r) => r.includes("stage_2")));
      assert.ok(!check(before + after).schema.allFlattenedPaths[0]?.optional);
    }
  });

  it("R1 F-124: spath replaces, rather than coexisting with, an obsolete object", () => {
    const spl = 'index=demo | eval p=json_object("a",1) | spath input=p path=a output=p | table p';
    assert.deepEqual(check(spl).paths, []);
    assert.deepEqual(check(spl.replace("output=p", "output=q")).paths, ["p.a"]);
    assert.deepEqual(check(spl.replace('"a",1', '"a",json_object("b",2)')).paths, ["p.b"]);
  });

  it("R2 F-087: foreach writes bind to the actual target and respect scalar replacement", () => {
    const spl = 'index=x | eval j=json_object("a",1) | foreach j [eval <<FIELD>>=2] | table j';
    const changed = check(spl);
    assert.deepEqual(changed.paths, []);
    assert.deepEqual(changed.lineage.finalFields, ["j"]);
    const untouched = check(spl.replace("<<FIELD>>=2", "<<FIELD>>_new=2"));
    assert.deepEqual(untouched.paths, ["j.a"]);
    const replaced = check(spl.replace(">>=2", '>>=json_object("b",2)'));
    assert.deepEqual(replaced.paths, ["j.b"]);
    assert.ok(replaced.schema.assignmentSnapshots?.some((s) => s.field === "j" && s.scopeId !== "root"));
  });

  it("same-name writes from non-JSON transforms clear only their target", () => {
    const prefix = 'index=x | eval p=json_object("k",1) | ';
    assert.deepEqual(check(prefix + "eventstats count AS p").paths, []);
    assert.deepEqual(check(prefix + "streamstats count AS p").paths, []);
    assert.deepEqual(check(prefix + "bin p AS bucketed").paths, ["p.k"]);
    assert.deepEqual(check(prefix + "bin p").paths, []);
    assert.deepEqual(check(prefix + "stats latest(p) AS keep").paths, ["keep.k"]);
  });
});

describe("relational branches", () => {
  it("R1 F-082 / R1 F-083 / R1 F-155: branch-only keys are possible but not mandatory", () => {
    for (const spl of [
      '| union [| makeresults | eval p=json_object("a",1)] [| makeresults | eval p=json_object("b",2)]',
      'index=demo | eval p=json_object("a",1) | appendpipe [eval p=json_object("b",2)] | table p',
      'index=demo | eval p=json_object("a",1) | append [| makeresults | eval p=json_object("b",2)] | table p',
    ]) {
      const { paths, schema } = check(spl);
      assert.deepEqual(paths, ["p.a", "p.b"]);
      assert.ok(schema.allFlattenedPaths.every((p) => p.optional));
      const same = check(spl.replace('"b",2', '"a",2'));
      assert.deepEqual(same.paths, ["p.a"]);
      assert.ok(!same.schema.allFlattenedPaths[0]?.optional);
    }
  });

  it("R1 F-154 / R2 F-092: appended columns and rows can expose a right-only JSON field", () => {
    const columns = check('index=demo | stats count BY host | appendcols [search index=aux | eval q=json_object("b",1) | fields q]');
    assert.deepEqual(columns.paths, ["q.b"]);
    assert.ok(columns.schema.allFlattenedPaths[0]?.optional);
    const rows = check('index=x | append [search index=y | eval j=json_object("a",1)]');
    assert.deepEqual(rows.paths, ["j.a"]);
    assert.ok(rows.schema.allFlattenedPaths[0]?.optional);
    assert.equal(rows.schema.jsonFields[0]?.presence, "may");
    assert.deepEqual(check('index=x | append [search index=y | eval j=json_object("a",1) | fields - j]').paths, []);
  });

  it("R2 F-095: a right-hand join contributes selected non-key fields, unlike a predicate subsearch", () => {
    const spl = 'index=x | join host [search index=y | eval j=json_object("a",1) | fields host,j]';
    const joined = check(spl);
    assert.deepEqual(joined.paths, ["j.a"]);
    assert.ok(joined.lineage.finalFields.includes("j"));
    assert.deepEqual(check(spl.replace("fields host,j", "fields host")).paths, []);
    const left = check(spl.replace("join host", "join type=left host"));
    assert.ok(left.schema.allFlattenedPaths[0]?.optional);
  });
});


describe("second-order transfers", () => {
  it("a later foreach iteration consumes the accumulator written by the previous one", () => {
    const spl = '| makeresults | eval a=json_object("x",1), b=json_object("y",2), out=json_object()'
      + ' | foreach a b [eval out=json_set(out,"<<FIELD>>",<<FIELD>>)] | table out';
    const { schema, paths } = check(spl);
    assert.deepEqual(paths, ["out.a.x", "out.b.y"]);
    const snapshots = schema.assignmentSnapshots?.filter((s) => s.scopeId !== "root" && s.field === "out");
    assert.equal(snapshots?.length, 2);
    assert.notEqual(snapshots?.[0]?.scopeId, snapshots?.[1]?.scopeId);
  });

  it("R2 F-064: known dynamic writes target the concrete field; unknown targets lower certainty", () => {
    const prefix = '| makeresults | eval k="foo",';
    const created = check(prefix + '{k}=json_object("v",1)');
    assert.deepEqual(created.paths, ["foo.v"]);
    assert.ok(!created.lineage.finalFields.includes("{k}"));
    const overwritten = check(prefix + 'foo=json_object("v",1),{k}=1');
    assert.deepEqual(overwritten.paths, []);
    const unknown = check('index=x | eval j=json_object("a",1),{host}=2');
    assert.ok(unknown.schema.allFlattenedPaths[0]?.optional);
    assert.ok(!unknown.lineage.finalFields.includes("{host}"));
  });

  it("R1 F-102: merge known inline row shapes and distinguish missing row values", () => {
    const rows = [{ j: { a: 1 } }, { j: { b: 2 } }];
    const source = (data: unknown) => "| makeresults format=json data=" + JSON.stringify(JSON.stringify(data));
    const one = check(source([{ item: 1 }]));
    assert.deepEqual(one.lineage.finalFields, ["item"]);
    assert.deepEqual(one.paths, []);
    const many = check(source(rows));
    assert.deepEqual(many.paths, ["j.a", "j.b"]);
    assert.ok(many.schema.allFlattenedPaths.every((p) => p.optional));
    assert.equal(many.schema.fields[0]?.presence, "must");
    const missing = check(source([...rows, { other: true }]));
    assert.equal(missing.schema.fields.find((f) => f.field === "j")?.presence, "may");
  });

  it("multivalue strings have no JSON structure until explicitly converted", () => {
    const spl = '| makeresults | eval j=json_array_to_mv(json_array("x","y"))';
    const scalar = check(spl);
    assert.deepEqual(scalar.paths, []);
    const value = scalar.schema.fields.find((f) => f.field === "j");
    assert.ok(value?.multivalue && !value.isJson);
    const json = check(spl + " | eval v=mv_to_json_array(j) | table v");
    assert.deepEqual(json.schema.allFlattenedPaths.map((k) => k.literalValue), ["x", "y"]);
    assert.ok(!json.schema.fields[0]?.multivalue);
  });

  it("a computed aggregation must not blindly inherit the tree of the input it references", () => {
    const prefix = '| makeresults | eval p=json_object("k",1) | stats ';
    assert.deepEqual(check(prefix + "values(p) AS q").paths, ["q[].k"]);
    assert.deepEqual(check(prefix + "values(eval(lower(p))) AS q").paths, []);
    assert.deepEqual(check(prefix + 'latest(eval(json_object("new",p))) AS q').paths, ["q.new.k"]);
  });

  it("a specific tojson type wins over an overlapping wildcard", () => {
    const prefix = '| makeresults | eval p=json_object("x",1), other=1 | tojson ';
    const suffix = " output_field=z | table z";
    assert.deepEqual(check(prefix + "json(p) str(*)" + suffix).paths, ["z.p.x", "z.other"]);
    assert.deepEqual(check(prefix + "str(p) json(*)" + suffix).paths, ["z.p", "z.other"]);
  });
});
