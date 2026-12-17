// Role: Exercise SPL1 field transfer and value-version regressions at the public validation entry point.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  analyzeLineage, analyzeOutputSchema, parseLookupClause, parseTstatsClause, validate,
  type ProjectContext,
} from "../src/index.js";
import { computeFieldFlow } from "../src/analyzer/fields.js";
import { fieldTransferFor } from "../src/analyzer/fieldTransfer.js";

function check(spl: string, context?: ProjectContext) {
  const result = validate(spl, { context });
  assert.equal(result.is_valid, true, JSON.stringify(result.errors));
  const { ast, lineage, outputSchema } = result;
  assert.ok(ast && lineage && outputSchema);
  const ids = new Set(lineage.nodes.map((n) => n.id));
  assert.equal(ids.size, lineage.nodes.length);
  for (const edge of lineage.edges) assert.ok(ids.has(edge.fromNodeId) && ids.has(edge.toNodeId));
  assert.deepEqual(lineage.finalFields, outputSchema.fields.map((f) => f.field));
  const flow = computeFieldFlow(ast, undefined, true, spl, { lineage });
  assert.deepEqual(flow.map((s) => [...s.fields_out]), lineage.stages.map((s) => s.activeFields));
  return { result, ast, lineage, outputSchema, flow };
}

function missing(spl: string, field: string, schemaFields: string[] = ["host"]) {
  const result = validate(spl, { context: { schemaFields } });
  assert.ok(result.errors.some((e) => e.code === "FLD001" && e.params?.fields?.includes(field)), spl);
}

describe("SPL1 field slots and versioned writes", () => {
  it("R1 F-045 / R2 F-050: tight eval dots concatenate and preserve both constructor dependencies", () => {
    for (const [left, right] of [["a", "b"], ["host", "source"]]) {
      const fields = [left!, right!];
      const { lineage, outputSchema } = check('index=x | eval j=json_object("k",' + fields.join(".") + ")", {
        schemaFields: fields,
      });
      assert.deepEqual(lineage.stages[1]!.reads, fields);
      assert.deepEqual(outputSchema.allFlattenedPaths[0]!.refs, fields);
      assert.ok(!lineage.finalFields.includes(fields.join(".")));
      missing("index=x | eval j='" + fields.join(".") + "'", fields.join("."), fields);
    }
  });

  it("R1 F-046 / R2 F-051: spath output and dotted paths survive both option orders", () => {
    for (const body of ["input=_raw path=item.color output=label", "output=label path=item.color"]) {
      const { ast, lineage } = check("index=x | spath " + body + " | table label", { schemaFields: ["_raw"] });
      assert.equal(ast.commands[1]!.options.path, "item.color");
      assert.deepEqual(lineage.stages[1]!.writes, ["label"]);
      assert.deepEqual(lineage.outputOrigins.label!.rootFields, ["_raw"]);
      assert.deepEqual(lineage.finalFields, ["label"]);
    }
    missing("index=x | spath path=item.color output=label | table item", "item");
  });

  it("R1 F-047 / R2 F-066: rex offset_field is a real write with its own edge", () => {
    for (const [src, expression] of [
      ["_raw", '"(?<c>red)" offset_field=pos'],
      ["host", 'field=host "(?<c>x)" offset_field=pos'],
    ] as const) {
      const { lineage } = check("index=x | rex " + expression + " | table c pos", { schemaFields: [src] });
      assert.deepEqual(lineage.stages[1]!.writes, ["c", "pos"]);
      assert.deepEqual(lineage.outputOrigins.pos!.rootFields, [src]);
      assert.ok(!lineage.finalFields.includes("offset_field"));
    }
    missing('index=x | rex "(?<c>red)" | table pos', "pos");
  });

  it("R1 F-048 / R2 F-068: inputlookup starts from its header, not a previous event catalog", () => {
    for (const name of ["demo", "demo.csv"]) {
      const context = { schemaFields: ["host"], lookups: { [name]: { name, fields: ["id", "color"] } } };
      for (const where of ["", ' WHERE color="red"']) {
        const { lineage, result } = check("| inputlookup demo.csv" + where + " | table color", context);
        assert.deepEqual(lineage.stages[0]!.writes, ["id", "color"]);
        assert.deepEqual(lineage.outputOrigins.color!.externalSources, ["lookup:" + name]);
        assert.ok(!result.issues.some((e) => e.code === "FLD001"));
      }
      assert.ok(validate("| inputlookup demo.csv | table host", { context }).errors.some((e) => e.code === "FLD001"));
    }
  });

  it("R1 F-049 / R2 F-053: transaction contributes duration and eventcount", () => {
    const { lineage } = check("index=x | transaction host | table duration eventcount", { schemaFields: ["host"] });
    assert.deepEqual(lineage.stages[1]!.writes, ["duration", "eventcount"]);
    assert.deepEqual(lineage.finalFields, ["duration", "eventcount"]);
    missing("index=x | transaction host | table eventtotal", "eventtotal");
  });

  it("R1 F-050 / R2 F-035: bin checks the current aggregation output including aliases", () => {
    for (const clause of ["count", "count BY host"]) {
      const { lineage } = check("index=x | stats " + clause + " | bin span=10 count");
      assert.deepEqual(lineage.stages[2]!.reads, ["count"]);
      assert.deepEqual(lineage.stages[2]!.writes, ["count"]);
    }
    const bad = validate("index=x | stats count AS n | bin span=10 count");
    assert.ok(bad.errors.some((e) => e.code === "SPL011" && e.reasonId === "sequence.bin"));
    assert.ok(!bad.lineage!.finalFields.includes("count"));
  });

  it("R1 F-051: recreating _raw after aggregation restores extraction availability", () => {
    const { lineage } = check('index=x | stats count | eval _raw="red" | rex "(?<x>red)"');
    assert.deepEqual(lineage.stages[3]!.reads, ["_raw"]);
    assert.ok(lineage.finalFields.includes("x"));
    for (const extractor of ['rex "(?<x>red)"', "spath path=x", 'regex "red"']) {
      const bad = validate("index=x | stats count | " + extractor);
      assert.ok(bad.errors.some((e) => e.code === "SPL010" && e.reasonId === "sequence.raw"), extractor);
      assert.ok(!bad.lineage!.finalFields.includes("_raw"));
    }
  });

  it("R1 F-071: omitted text and options-only calls preserve the typed AST's effects", () => {
    const spl = 'index=demo | eval p=json_object("a",1) | table p';
    const { ast } = check(spl);
    for (const graph of [analyzeLineage(ast), analyzeLineage(ast, {}), analyzeLineage(ast, spl)]) {
      assert.deepEqual(graph.finalFields, ["p"]);
      assert.deepEqual(analyzeOutputSchema(ast, spl, { lineage: graph }).allFlattenedPaths.map((p) => p.path), ["p.a"]);
      assert.ok(!graph.finalFields.includes("_raw"));
    }
  });

  it("R1 F-086: the first a, not the last a, is the source of b", () => {
    const { lineage } = check("index=demo | eval a=host,b=a,a=source | table b");
    const versions = lineage.nodes.filter((n) => n.field === "a" && n.stageIndex === 1);
    assert.deepEqual(versions.map((n) => n.assignmentIndex), [0, 2]);
    assert.notEqual(versions[0]!.id, versions[1]!.id);
    const dependency = lineage.edges.find((e) => e.fromField === "a" && e.toField === "b");
    assert.equal(dependency?.fromNodeId, versions[0]!.id);
    assert.deepEqual(lineage.outputOrigins.b!.rootFields, ["host"]);
    assert.ok(!lineage.outputOrigins.b!.steps.some((s) => s.valueId === versions[1]!.id));
  });

  it("R1 F-087 / R2 F-062: missing reads never resurrect explicitly dropped values", () => {
    for (const op of ["stats count", "fields - source"]) {
      const { lineage } = check('index=x | ' + op + ' | eval z=source | where source="x"');
      assert.deepEqual(lineage.diagnostics.map((d) => [d.code, d.stageIndex, d.droppedByStage]), [
        ["LIN001", 2, 1], ["LIN001", 3, 1],
      ]);
      assert.ok(!lineage.finalFields.includes("source"));
      assert.ok(!lineage.stages[2]!.activeFields.includes("source"));
      assert.equal(lineage.stages[3]!.presence?.source, "absent");
    }
  });

  it("R1 F-088 / R2 F-063: mid-pipeline search consumes its predicate without regenerating events", () => {
    const { lineage } = check("index=x | fields - host | search host=red");
    const stage = lineage.stages[2]!;
    assert.equal(stage.category, "streaming");
    assert.deepEqual(stage.reads, ["host"]);
    assert.deepEqual(stage.writes, []);
    assert.equal(lineage.diagnostics[0]?.droppedByCommand, "fields");
    assert.ok(!lineage.finalFields.includes("host"));
  });

  it("R1 F-089 / R2 F-061: single quotes are references, double quotes are constants", () => {
    missing("index=x | eval x='missing.name'", "missing.name");
    missing("index=x | where 'absent.name'=1", "absent.name");
    const { lineage } = check('index=x | eval y="absent.name" | where y="absent.name"', { schemaFields: ["host"] });
    assert.deepEqual(lineage.stages[1]!.reads, []);
    assert.deepEqual(lineage.stages[2]!.reads, ["y"]);
  });

  it("R1 F-090: multiplication in mvmap reads two fields, not a wildcard", () => {
    const { lineage } = check("index=x | eval y=mvmap(results,results*threshold)");
    assert.deepEqual(lineage.stages[1]!.reads, ["results", "threshold"]);
    assert.ok(!lineage.finalFields.includes("results*threshold"));
  });

  it("R1 F-091 / R2 F-065: compound aggregates preserve every source, not just the first one", () => {
    const sum = check("index=x | stats sum(eval(a + b)) AS total");
    assert.deepEqual(sum.lineage.outputOrigins.total!.rootFields, ["a", "b"]);
    const count = check('index=x | stats count(eval(host="a" AND source="b")) AS hits');
    assert.deepEqual(count.lineage.stages[1]!.reads, ["host", "source"]);
    assert.deepEqual(count.lineage.outputOrigins.hits!.rootFields, ["host", "source"]);
    assert.ok(!count.result.optimizations?.some((item) => item.id === "OPT_TSTATS_OPPORTUNITY"));
  });

  it("R1 F-092: qualified tstats grouping slots stay whole", () => {
    const spl = "| tstats count FROM datamodel=Demo.Items BY Items.color Items.size";
    const { ast, lineage } = check(spl);
    assert.deepEqual(parseTstatsClause(spl, ast.commands[0]!).byFields, ["Items.color", "Items.size"]);
    assert.deepEqual(lineage.finalFields, ["Items.color", "Items.size", "count"]);
    assert.ok(!lineage.finalFields.includes("Items"));
  });

  it("R1 F-093: a field named output is legal in BY", () => {
    const { lineage } = check('index=x | eval output="ok" | stats count AS n BY output');
    assert.deepEqual(lineage.finalFields, ["output", "n"]);
    assert.ok(!lineage.finalFields.includes("count"));
  });

  it("R1 F-094: rex field slots keep a qualified name as one source", () => {
    const { lineage } = check('index=x | rex field=item.name "(?<tag>red)"');
    assert.deepEqual(lineage.stages[1]!.reads, ["item.name"]);
    assert.deepEqual(lineage.outputOrigins.tag!.rootFields, ["item.name"]);
    assert.ok(!lineage.outputOrigins.tag!.rootFields.includes("item"));
  });

  it("R1 F-095 / R2 F-067: lookup .csv belongs to the table name, never a phantom match key", () => {
    for (const name of ["demo", "demo.csv"]) {
      const context = { lookups: { [name]: { name, fields: ["host", "color"] } } };
      const spl = "index=x | lookup demo.csv host OUTPUT color";
      const { ast, result, lineage } = check(spl, context);
      assert.equal(parseLookupClause(spl, ast.commands[1]!).table, "demo.csv");
      assert.deepEqual(lineage.stages[1]!.reads, ["host"]);
      assert.ok(!result.issues.some((e) => e.code === "LKP001"));
      const bad = validate(spl.replace("color", "absent"), { context });
      assert.deepEqual(bad.issues.filter((e) => e.code === "LKP001").map((e) => e.params?.field), ["absent"]);
    }
  });

  it("R1 F-096: implicit lookup outputs omit all match columns and depend on every key", () => {
    const context = { lookups: { catalog: { name: "catalog", fields: ["a", "b", "c"] } } };
    const { lineage } = check("index=x | lookup catalog a AS host b AS source", context);
    assert.deepEqual(lineage.stages[1]!.writes, ["c"]);
    assert.deepEqual(lineage.edges.filter((e) => e.toField === "c").map((e) => e.fromField), ["host", "source"]);
    assert.ok(!lineage.finalFields.some((f) => f === "a" || f === "b"));
  });

  it("R1 F-097 / R2 F-069: bin aliases and bucket aliases write a new target", () => {
    for (const [body, src, dest] of [["bin span=10 score AS band", "score", "band"], ["bucket span=5m _time AS b", "_time", "b"]] as const) {
      const { lineage } = check("index=x | " + body, { schemaFields: [src] });
      assert.deepEqual(lineage.stages[1]!.reads, [src]);
      assert.ok(!lineage.stages[1]!.writes.includes(src));
      assert.deepEqual(lineage.stages[1]!.writes, [dest]);
      assert.ok(lineage.finalFields.includes(src));
    }
  });

  it("R1 F-098 / R1 F-099 / R2 F-070 / R2 F-071: top and rare honor aliases and opt-outs", () => {
    for (const name of ["top", "rare"]) {
      const hidden = check("index=x | " + name + " showcount=false showperc=false host");
      assert.deepEqual(hidden.lineage.finalFields, ["host"]);
      const aliased = check("index=x | " + name + " countfield=n percentfield=p host");
      assert.deepEqual(aliased.lineage.finalFields, ["host", "n", "p"]);
      assert.ok(!aliased.lineage.finalFields.includes("percent"));
    }
  });

  it("R1 F-100 / R1 F-101 / R2 F-073 / R2 F-074: serialization replaces input with search", () => {
    for (const body of ["format", "fields host | format", "return $host"]) {
      const { lineage } = check("index=x | " + body);
      assert.ok(lineage.stages.at(-1)!.reads.includes("host"));
      assert.deepEqual(lineage.finalFields, ["search"]);
      assert.ok(!lineage.finalFields.includes("host"));
    }
  });

  it("R1 F-102: static makeresults data supplies its actual columns", () => {
    const { lineage } = check('| makeresults format=json data="[{\\"item\\":1}]"');
    assert.ok(lineage.stages[0]!.writes.includes("item"));
    assert.ok(!lineage.finalFields.includes("host"));
    assert.ok(!check("| makeresults").lineage.finalFields.includes("item"));
  });

  it("R1 F-115 / R2 F-052: tojson selection and catalog availability use the same writes", () => {
    const { lineage } = check('index=x | eval data=json_object("k",1) | tojson data* output_field=z');
    assert.deepEqual(lineage.stages[2]!.reads, ["data"]);
    assert.ok(lineage.edges.some((e) => e.fromField === "data" && e.toField === "z"));
    assert.ok(!lineage.finalFields.includes("data*"));
    const res = check("index=x | tojson output_field=out | table out", { schemaFields: ["host", "source"] });
    assert.deepEqual(res.outputSchema.jsonFields.map((f) => f.field), ["out"]);
    missing("index=x | tojson output_field=out | table other", "other");
  });

  it("R1 F-148: routing predicates never imply event columns", () => {
    const { lineage } = check("index=demo splunk_federated_provider=demo color=red");
    assert.ok(lineage.stages[0]!.reads.includes("color"));
    assert.ok(!lineage.stages[0]!.reads.includes("splunk_federated_provider"));
    assert.ok(!lineage.finalFields.includes("splunk_federated_provider"));
  });

  it("R1 F-151: prestats intermediate fields cannot promise the eventual AS alias", () => {
    const spl = "| tstats prestats=true count AS n BY host";
    const { lineage, ast } = check(spl);
    assert.ok(lineage.finalFields.includes("host"));
    assert.ok(!lineage.finalFields.includes("n"));
    assert.deepEqual(parseTstatsClause(spl, ast.commands[0]!).outputs, []);
    assert.ok(check(spl.replace("true", "false")).lineage.finalFields.includes("n"));
  });

  it("R2 F-064: dynamic targets read the previous binding or remain unresolved", () => {
    const { lineage } = check('| makeresults | eval k="foo", {k}=1');
    assert.deepEqual(lineage.stages[1]!.reads, ["k"]);
    assert.deepEqual(lineage.stages[1]!.writes, ["k", "foo"]);
    const dynamic = check("index=x | eval k=host, {k}=1");
    assert.ok(dynamic.lineage.stages[1]!.opaque);
    assert.ok(!dynamic.lineage.finalFields.includes("{k}"));
  });

  it("R2 F-072: makemv and mvexpand are distinct writes with different cardinalities", () => {
    const spl = 'index=x | makemv delim="," host | mvexpand host';
    const { ast, lineage } = check(spl);
    const [, split, expanded] = fieldTransferFor(ast, spl, { lineage }).stages;
    assert.deepEqual(split!.reads, ["host"]);
    assert.deepEqual(expanded!.reads, ["host"]);
    assert.equal(split!.after.get("host")!.multivalue, true);
    assert.equal(expanded!.after.get("host")!.multivalue, false);
    assert.notEqual(split!.after.get("host")!.valueId, expanded!.after.get("host")!.valueId);
    assert.equal(split!.cardinality, "preserve");
    assert.equal(expanded!.cardinality, "expand");
  });

  it("lookup keyword slots distinguish quoted names from markers and reject incomplete aliases", () => {
    const { lineage } = check('index=x | lookup demo.csv "output" AS host OUTPUT "outputnew" AS color');
    assert.deepEqual(lineage.stages[1]!.reads, ["host"]);
    assert.deepEqual(lineage.stages[1]!.writes, ["color"]);
    for (const tail of ["OUTPUT", "OUTPUT color AS", "OUTPUT color OUTPUTNEW other"]) {
      const bad = validate("index=x | lookup demo.csv host " + tail);
      assert.ok(bad.errors.some((e) => e.code === "SPL014"));
      assert.deepEqual(bad.lineage!.stages[1]!.writes, []);
    }
  });

  it("unaliased compound aggregations retain the expression in the output name", () => {
    const { lineage } = check("index=x | stats sum(eval(a * b))");
    assert.deepEqual(lineage.finalFields, ["sum(eval(a * b))"]);
    assert.deepEqual(lineage.outputOrigins["sum(eval(a * b))"]!.rootFields, ["a", "b"]);
    assert.ok(!lineage.finalFields.includes("sum(a)"));
  });

  it("a missing group-by reference cannot reintroduce a dropped field", () => {
    const { lineage } = check("index=x | fields - host | stats count BY host");
    assert.deepEqual(lineage.finalFields, ["count"]);
    assert.equal(lineage.diagnostics[0]?.droppedByCommand, "fields");
    const strict = validate("index=x | fields - host | search host=red", { schemaFields: new Set(["host"]) });
    const facts = strict.issues.filter((i) => i.code === "FLD001" || i.code === "LIN001");
    assert.deepEqual(facts.map((f) => f.reasonId), ["field.dropped", "field.dropped"]);
    assert.ok(facts.every((f) => f.params?.dropStageIndex === 1));
    assert.equal(strict.diagnostics!.filter((g) => g.root.reasonId === "field.dropped").length, 1);
  });
});
