// Role: Full TypeScript parity test suite covering commands, aliases, functions, parser, schema fields, packs, and JSON contract.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  validate,
  buildValidationJsonDict,
  DEFAULT_REGISTRY,
  createRegistry,
  listBuiltInPacks,
  Lexer,
  TokenType,
  ExpressionParser,
  CommandParser,
  OUTPUT_JSON_SCHEMA_VERSION,
} from "../src/index.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..", "..", "..");

const ALLOWED_FUNC_CATEGORIES = new Set([
  "evaluation",
  "statistical",
  "evaluation_and_statistical",
  "statistical_charting",
]);

describe("native registry completeness & immutability", () => {
  it("exposes >= 170 default commands, 20 aliases, >= 155 functions, and built-in packs", () => {
    assert.ok(Object.keys(DEFAULT_REGISTRY.commands).length >= 170);
    assert.ok(Object.keys(DEFAULT_REGISTRY.commandAliases).length >= 20);
    assert.ok(Object.keys(DEFAULT_REGISTRY.functions).length >= 155);
    assert.deepEqual(listBuiltInPacks(), ["dbconnect", "mltk", "security_addons"]);
  });

  it("validates every registered command alias resolves to a real command", () => {
    for (const [alias, canonical] of Object.entries(DEFAULT_REGISTRY.commandAliases)) {
      const def = DEFAULT_REGISTRY.getCommand(alias);
      assert.ok(def, `Alias '${alias}' -> '${canonical}' must resolve`);
      assert.equal(def.name, canonical);
    }
  });

  it("isolates custom command packs per call without global mutation", () => {
    const customReg = createRegistry({
      enabledPacks: [],
      customPacks: [
        {
          name: "acme_custom",
          commands: {
            mycustomcmd: { type: "streaming" },
            mygen: { type: "generating" },
          },
          aliases: { mc: "mycustomcmd" },
        },
      ],
    });

    // Custom registry recognizes custom commands & aliases, and excludes MLTK pack since enabledPacks=[]
    assert.equal(validate("| mygen | mycustomcmd | mc", { strict: true, registry: customReg }).errors.length, 0);
    assert.ok(
      validate("| makeresults | fit LinearRegression x", { strict: true, registry: customReg }).errors.some(
        (e) => e.code === "SPL013",
      ),
    );

    // Default registry remains completely unaffected (no global state leakage)
    assert.ok(
      validate("| makeresults | mycustomcmd", { strict: true }).errors.some((e) => e.code === "SPL013"),
    );
    assert.equal(validate("| makeresults | fit LinearRegression x", { strict: true }).errors.length, 0);
  });
});

describe("function registry parity (all 155+ functions)", () => {
  it("every function has lowercase key, nonempty syntax, valid category, and valid arity boundaries", () => {
    for (const [name, fd] of Object.entries(DEFAULT_REGISTRY.functions)) {
      assert.equal(name, name.toLowerCase());
      assert.equal(fd.name, name);
      assert.ok(fd.syntax.trim().length > 0, `Empty syntax for ${name}`);
      assert.ok(ALLOWED_FUNC_CATEGORIES.has(fd.category), `Bad category ${fd.category} for ${name}`);

      for (const ctx of ["eval", "stats"]) {
        const spec = DEFAULT_REGISTRY.getFunction(name, ctx);
        if (!spec) continue;
        if (spec.min_args > 0) {
          assert.ok(
            DEFAULT_REGISTRY.validateFunctionArity(name, spec.min_args - 1, ctx),
            `${name} (${ctx}) should fail underflow`,
          );
        }
        assert.equal(
          DEFAULT_REGISTRY.validateFunctionArity(name, spec.min_args, ctx),
          undefined,
          `${name} (${ctx}) min arity should pass`,
        );
        if (spec.max_args !== null) {
          assert.equal(
            DEFAULT_REGISTRY.validateFunctionArity(name, spec.max_args, ctx),
            undefined,
            `${name} (${ctx}) max arity should pass`,
          );
          assert.ok(
            DEFAULT_REGISTRY.validateFunctionArity(name, spec.max_args + 1, ctx),
            `${name} (${ctx}) should fail overflow`,
          );
        }
      }
    }
  });

  it("supports percentile dynamic patterns and stats-only / eval-only context enforcement", () => {
    for (const fn of ["perc95", "p50", "exactperc99", "upperperc90"]) {
      const st = DEFAULT_REGISTRY.getFunction(fn, "stats");
      assert.ok(st, fn);
      assert.equal(DEFAULT_REGISTRY.validateFunctionArity(fn, 1, "stats"), undefined);
      assert.ok(DEFAULT_REGISTRY.validateFunctionArity(fn, 2, "stats"));
      assert.ok(DEFAULT_REGISTRY.validateFunctionContext(fn, "eval"));
    }

    for (const fn of ["sum", "avg", "min", "max"]) {
      assert.equal(DEFAULT_REGISTRY.validateFunctionArity(fn, 2, "eval"), undefined);
      assert.ok(DEFAULT_REGISTRY.validateFunctionArity(fn, 2, "stats"));
    }

    assert.ok(validate("| makeresults | eval x = dc(foo)").errors.some((e) => e.code === "SPL021"));
    assert.ok(validate("| makeresults | stats mvindex(field, 1)").errors.some((e) => e.code === "SPL021"));
    assert.ok(validate("| makeresults | eval x = notarealfunction(1)").errors.some((e) => e.code === "SPL023"));
    assert.equal(validate("| makeresults | timechart span=5m per_minute(bytes) BY host", { strict: true }).errors.length, 0);
    assert.equal(validate("| makeresults | stats c(host) BY source", { strict: true }).errors.length, 0);
  });
});

describe("command syntax, aliases, and official Splunk 10.0 additions", () => {
  const validSplSamples: [string, string][] = [
    ["bucket alias", "| makeresults count=1 | bucket _time span=1h"],
    ["kv alias", "| makeresults count=1 | kv"],
    ["discretize alias", "| makeresults count=1 | discretize _time span=1h"],
    ["transam alias", "| makeresults count=1 | transam host maxspan=30m"],
    ["ctable alias", "| makeresults count=1 | ctable status method"],
    ["arules", "index=web | arules sup=5 conf=0.7 method uri"],
    ["associate", "index=web | associate supcnt=10 status method"],
    ["contingency", "index=web | contingency status method"],
    ["correlate", "index=web | correlate"],
    ["diff", "index=web | head 2 | diff"],
    ["localop", "index=web | localop | stats count"],
    ["metasearch", "| metasearch index=_internal"],
    ["nomv", "index=web | nomv tags"],
    ["savedsearch", "| savedsearch my_saved_report"],
    ["sistats", "index=web | sistats count BY host"],
    ["timewrap", "index=web | timechart span=1h count | timewrap 1d"],
    ["xmlunescape", "index=web | xmlunescape"],
    ["xpath", 'index=web | xpath outfield=title "//title"'],
    ["dbxquery pack", '| dbxquery connection=prod query="SELECT 1"'],
    ["stats whitespace agg", "index=web | stats count values(user_id) AS user_id BY host"],
    ["mid-pipeline search", 'index=main | search foo IN ("a","b") | stats count'],
  ];

  for (const [label, spl] of validSplSamples) {
    it(`validates ${label}`, () => {
      const res = validate(spl, { strict: true });
      assert.equal(
        res.errors.length,
        0,
        `${label} failed: ${res.errors.map((e) => `${e.code}: ${e.message}`).join("; ")}`,
      );
    });
  }

  it("rejects bare fieldformat and missing pipes cleanly", () => {
    assert.ok(validate("| makeresults count=1 | fieldformat").errors.some((e) => e.code === "SPL014"));
    assert.ok(validate("index=test | bin _time span=1d\n sort -cc,test1").errors.some((e) => e.code === "SPL012"));
    assert.equal(validate("index=test\n eval -cc,test1").ast?.commands.length, 1);
    assert.ok(!validate("index=test\n eval -cc,test1").errors.some((e) => e.code === "SPL012"));
  });
});

describe("parser, lexer, schema-aware fields, and JSON contract 1.0 parity", () => {
  it("parses core expressions and command options accurately", () => {
    const lex = (s: string) => new Lexer(s).tokenize().filter((t) => t.type !== TokenType.EOF);

    const dotted = new ExpressionParser(lex("dns.sld")).parseExpression();
    assert.equal(dotted.kind, "BinaryOp");
    if (dotted.kind === "BinaryOp") assert.equal(dotted.operator, ".");
    const quoted = new ExpressionParser(lex("'dns.sld'")).parseExpression();
    assert.equal(quoted.kind, "FieldRef");
    if (quoted.kind === "FieldRef") assert.equal(quoted.name, "dns.sld");

    const eq = new ExpressionParser(lex("status == 200")).parseExpression();
    assert.equal(eq.kind, "BinaryOp");
    if (eq.kind === "BinaryOp") assert.equal(eq.operator, "==");

    const like = new ExpressionParser(lex('user LIKE "adm%"')).parseExpression();
    assert.equal(like.kind, "BinaryOp");
    if (like.kind === "BinaryOp") assert.equal(like.operator, "LIKE");

    const opts = new CommandParser(lex('span="1h" count=10 append=true')).parseOptions();
    assert.deepEqual(opts, { span: "1h", count: 10, append: true });
  });

  it("enforces schema-aware missing field diagnostics", () => {
    const bad = validate("| makeresults | eval x = foo | stats count BY x", {
      schemaFields: new Set(["_time", "_raw", "bar"]),
      schemaMissingSeverity: "error",
    });
    assert.ok(bad.errors.some((e) => e.code === "FLD001"));

    const okStats = validate("index=web | stats count BY host | where count>0", {
      schemaFields: new Set(["host"]),
      schemaMissingSeverity: "error",
    });
    assert.equal(okStats.errors.length, 0);

    const okTop = validate("index=web | top 5 host | where count>0", {
      schemaFields: new Set(["host"]),
      schemaMissingSeverity: "error",
    });
    assert.equal(okTop.errors.length, 0);
  });

  it("matches cli-json-output.schema.json required fields and types", () => {
    const schemaPath = path.join(repoRoot, "docs", "contract", "cli-json-output.schema.json");
    const schema = JSON.parse(fs.readFileSync(schemaPath, "utf8"));
    const payload = buildValidationJsonDict(validate("index=web | stats count BY host", { strict: true }), {
      warningGroups: "all",
    });

    assert.equal(payload.output_schema_version, OUTPUT_JSON_SCHEMA_VERSION);
    for (const reqKey of schema.required as string[]) {
      assert.ok(reqKey in payload, `Missing contract key '${reqKey}'`);
    }
    assert.equal(typeof payload.valid, "boolean");
    assert.ok(Array.isArray(payload.errors));
    assert.ok(Array.isArray(payload.warnings));
  });
});
