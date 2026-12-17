import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  validate,
  Lexer,
  TokenType,
  mergeConfLayers,
  resolveConfLayers,
  buildDiscoveryQueries,
  parseIndexFieldsPaste,
  parseMacrosImport,
  parseLimitsImport,
  resolveCatalogFieldsForQuery,
} from "../src/index.js";

describe("Official default + local .conf layering", () => {
  it("merges local/limits.conf over official defaults and reflects live thresholds", () => {
    const spl = "index=main | join user [search index=users] | stats count by user";
    const baseline = validate(spl);
    const baseJoin = baseline.warnings.find((w) => w.code === "LIMJOI");
    assert.ok(baseJoin, "expected default join limit warning");
    assert.match(baseJoin.message, /50,000/);

    const overridden = validate(spl, {
      context: {
        confLayers: {
          limits: {
            localText: "[join]\nsubsearch_maxout = 100000\n",
          },
        },
      },
    });
    const ovJoin = overridden.warnings.find((w) => w.code === "LIMJOI");
    assert.ok(ovJoin, "expected updated join limit warning");
    assert.match(ovJoin.message, /50,000/);
    assert.equal(ovJoin.params?.source, "searchresults.maxresultrows");
    assert.equal(overridden.effectiveLimits?.["join.subsearch_maxout"], 100000);
    assert.equal(overridden.confOverrides?.length, 1);
    assert.equal(overridden.confOverrides?.[0]?.key, "subsearch_maxout");

    const unlimited = validate("index=main | mvexpand items", {
      context: {
        confLayers: {
          limits: {
            localText: "[mvexpand]\nmax_mem_usage_mb = 0\n",
          },
        },
      },
    });
    assert.equal(
      unlimited.warnings.find((w) => w.code === "LIMMVE"),
      undefined,
      "0 in local/limits.conf should suppress mvexpand memory cap warning",
    );
  });

  it("extracts props.conf fields, macros.conf definitions, and commands.conf custom commands", () => {
    const resolved = resolveConfLayers({
      macros: {
        defaultText: "[prod_idx]\ndefinition = index=web\n",
        localText: "[prod_idx]\ndefinition = index=web_v2 sourcetype=access_combined\n",
      },
      props: {
        localText: [
          "[access_combined]",
          "EXTRACT-req = uri=(?<req_path>\\S+)\\s+lat=(?<req_ms>\\d+)",
          "EVAL-is_slow = if(req_ms>500, 1, 0)",
          "FIELDALIAS-client = src_ip AS client_ip",
          "LOOKUP-geo = geo_table ip AS client_ip OUTPUT country AS geo_country",
        ].join("\n"),
      },
      commands: {
        localText: "[enrich_threat]\ngenerating = false\nstreaming = true\n",
      },
    });

    assert.equal(resolved.macros["prod_idx"]?.definition, "index=web_v2 sourcetype=access_combined");
    assert.deepEqual(resolved.propsFieldsByStanza["access_combined"], [
      "client_ip",
      "geo_country",
      "is_slow",
      "req_ms",
      "req_path",
    ]);
    assert.ok(resolved.customCommandsPack?.commands?.["enrich_threat"]);

    const res = validate("`prod_idx` | enrich_threat | where is_slow=1 | stats count by geo_country", {
      context: {
        confLayers: {
          macros: {
            defaultText: "[prod_idx]\ndefinition = index=web\n",
            localText: "[prod_idx]\ndefinition = index=web_v2 sourcetype=access_combined\n",
          },
          props: {
            localText: [
              "[access_combined]",
              "EXTRACT-req = uri=(?<req_path>\\S+)\\s+lat=(?<req_ms>\\d+)",
              "EVAL-is_slow = if(req_ms>500, 1, 0)",
              "LOOKUP-geo = geo_table ip AS client_ip OUTPUT country AS geo_country",
            ].join("\n"),
          },
          commands: {
            localText: "[enrich_threat]\ngenerating = false\nstreaming = true\n",
          },
        },
      },
    });
    assert.equal(res.is_valid, true);
    assert.equal(res.errors.length, 0);
    assert.equal(res.macroExpansion?.didExpand, true);
  });

  it("tracks stanza+key overrides accurately in mergeConfLayers", () => {
    const { merged, overrides } = mergeConfLayers(
      "limits.conf",
      "[subsearch]\nmaxout = 10000\nmaxtime = 60\n",
      "[subsearch]\nmaxout = 25000\n",
    );
    assert.equal(merged["subsearch"]?.["maxout"], "25000");
    assert.equal(merged["subsearch"]?.["maxtime"], "60");
    assert.equal(overrides.length, 1);
    assert.equal(overrides[0]?.defaultValue, "10000");
    assert.equal(overrides[0]?.overrideValue, "25000");
  });
});

describe("Index field catalog & Search Bar paste importers", () => {
  it("generates safe bounded discovery queries", () => {
    const queries = buildDiscoveryQueries("security", "WinEventLog:Sysmon");
    assert.equal(queries.length, 5);
    assert.match(queries[1]!.spl, /head 2000/);
    assert.match(queries[1]!.spl, /fieldsummary maxvals=1/);
    assert.match(queries[3]!.spl, /tojson output_field=json/);
  });

  it("parses TSV, CSV, JSONL, and plain field lists into IndexSchemaRecord[]", () => {
    const tsv = [
      "index\tsourcetype\tfield\tcount",
      "sec\tsysmon\tImage\t1200",
      "sec\tsysmon\tCommandLine\t1180",
      "sec\tsysmon\tUser\t1200",
    ].join("\n");
    const recs = parseIndexFieldsPaste(tsv);
    assert.equal(recs.length, 1);
    assert.equal(recs[0]?.index, "sec");
    assert.equal(recs[0]?.sourcetype, "sysmon");
    assert.deepEqual(
      recs[0]?.fields.map((f) => f.name),
      ["CommandLine", "Image", "User"],
    );

    const resolved = resolveCatalogFieldsForQuery(
      "index=sec sourcetype=sysmon | stats count by Image CommandLine",
      recs,
    );
    assert.equal(resolved.fields.has("Image"), true);
    assert.equal(resolved.fields.has("CommandLine"), true);

    const val = validate("index=sec sourcetype=sysmon | stats count by Image CommandLine", {
      context: { indexCatalog: recs },
    });
    assert.equal(val.is_valid, true);
    assert.equal(val.errors.filter((e) => e.code === "FLD001").length, 0);
  });

  it("parses Splunk REST tojson macro and limits exports", () => {
    const macroJsonl = [
      "json",
      JSON.stringify({
        title: "sysmon",
        definition: "index=sec sourcetype=XmlWinEventLog:Microsoft-Windows-Sysmon/Operational",
        args: "",
        iseval: "0",
        "eai:acl.app": "Splunk_TA_windows",
      }),
      JSON.stringify({
        title: "security_content_ctime(1)",
        definition: "convert timeformat=\"%Y-%m-%dT%H:%M:%S\" ctime($field$)",
        args: "field",
        iseval: "0",
      }),
    ].join("\n");

    const parsed = parseMacrosImport(macroJsonl);
    assert.ok(parsed.macros["sysmon"]);
    assert.ok(parsed.macros["security_content_ctime(1)"]);
    assert.match(parsed.confText, /\[security_content_ctime\(1\)\]/);

    const limitsJsonl = [
      "json",
      JSON.stringify({ title: "subsearch", maxout: "50000", maxtime: "120", "eai:acl.app": "system" }),
    ].join("\n");
    const limitsIni = parseLimitsImport(limitsJsonl);
    assert.match(limitsIni, /\[subsearch\]/);
    assert.match(limitsIni, /maxout = 50000/);
  });
});

describe("Dashboard $token$ tolerance", () => {
  it("lexes $token$, $time.earliest$, and $host|s$ without splitting pipes or emitting SPL007", () => {
    const spl =
      "index=$idx$ host=$host_tok|s$ earliest=$global_time.earliest$ latest=$global_time.latest$ | stats count by host";
    const toks = new Lexer(spl).tokenize();
    assert.equal(
      toks.filter((t) => t.type === TokenType.ERROR).length,
      0,
      "no lexer errors expected on dashboard tokens",
    );
    assert.ok(toks.some((t) => t.value === "$host_tok|s$" && t.type === TokenType.IDENTIFIER));
    assert.ok(toks.some((t) => t.value === "$global_time.earliest$" && t.type === TokenType.IDENTIFIER));
    assert.equal(
      toks.filter((t) => t.type === TokenType.PIPE).length,
      1,
      "pipe inside $host_tok|s$ must not split the SPL pipeline",
    );

    const res = validate(spl);
    assert.equal(res.is_valid, true);
    assert.equal(res.ast?.commands.length, 2);
  });
});
