#!/usr/bin/env node
// Role: Compile official Splunk 10.0.1 searchbnf.conf, help.splunk.com snapshot, registry, and Chinese CheatSheet into referenceData.ts.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "../..");

const bnfPath = path.join(repoRoot, "data/official_conf/searchbnf.conf");
const helpSnapPath = path.join(repoRoot, "data/official_conf/help_splunk_10_0_snapshot.json");
const cmdsRegPath = path.join(repoRoot, "data/registry/commands.core.json");
const funcsRegPath = path.join(repoRoot, "data/registry/functions.core.json");
const zhPath = path.join(repoRoot, "data/reference/cheatsheet_zh.json");
const outPath = path.join(repoRoot, "typescript/workbench/src/generated/referenceData.ts");

function parseBnfCommands(text) {
  const stanzas = {};
  let current = null;
  let activeKey = null;
  let continuing = false;

  for (const rawLine of text.split(/\r?\n/)) {
    if (continuing && current && activeKey) {
      const hasMore = rawLine.endsWith("\\");
      const piece = hasMore ? rawLine.slice(0, -1) : rawLine;
      stanzas[current][activeKey] += " " + piece.trim();
      continuing = hasMore;
      continue;
    }
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const hdr = /^\[([^\]]+)\]$/.exec(trimmed);
    if (hdr) {
      current = hdr[1].trim();
      if (!stanzas[current]) stanzas[current] = {};
      activeKey = null;
      continuing = false;
      continue;
    }
    if (!current) continue;
    const eq = rawLine.indexOf("=");
    if (eq === -1) continue;
    const k = rawLine.slice(0, eq).trim().toLowerCase();
    let v = rawLine.slice(eq + 1).trim();
    if (v.endsWith("\\")) {
      v = v.slice(0, -1).trimEnd();
      continuing = true;
    } else {
      continuing = false;
    }
    stanzas[current][k] = v;
    activeKey = k;
  }

  const byCmd = {};
  for (const [name, props] of Object.entries(stanzas)) {
    if (!name.endsWith("-command")) continue;
    const cmdName = name.slice(0, -"-command".length).toLowerCase();
    byCmd[cmdName] = props;
  }
  return byCmd;
}

function cleanText(s) {
  return (s || "").replace(/\s+/g, " ").replace(/\\i\\|\\p\\/g, "").trim();
}

const bnf = parseBnfCommands(fs.readFileSync(bnfPath, "utf8"));
const helpSnap = JSON.parse(fs.readFileSync(helpSnapPath, "utf8"));
const cmdsReg = JSON.parse(fs.readFileSync(cmdsRegPath, "utf8"));
const funcsReg = JSON.parse(fs.readFileSync(funcsRegPath, "utf8"));
const zhData = JSON.parse(fs.readFileSync(zhPath, "utf8"));

const aliasesByTarget = {};
for (const [alias, target] of Object.entries(cmdsReg.aliases || {})) {
  if (!aliasesByTarget[target]) aliasesByTarget[target] = [];
  aliasesByTarget[target].push(alias);
}

const commands = Object.entries(cmdsReg.commands)
  .map(([name, def]) => {
    const b = bnf[name] || {};
    const stageType = def.type || "streaming";
    const summaryZh = zhData.commandSummariesZh?.[name] || "";
    const shortdesc = cleanText(b.shortdesc || "");
    const syntax = cleanText(b.simplesyntax || b.syntax || name);
    const example = cleanText(b.example1 || "");
    const comment = cleanText(b.comment1 || "");
    const related = (b.related || "")
      .split(/[\s,]+/)
      .map((r) => r.trim().toLowerCase())
      .filter((r) => r && r !== name && cmdsReg.commands[r])
      .slice(0, 6);
    const aliases = aliasesByTarget[name] || [];
    const docUrl = `https://help.splunk.com/en/splunk-enterprise/search/spl-search-reference/10.0/search-commands/${name}`;

    return {
      name,
      type: stageType,
      filtersEvents: Boolean(def.filters_events),
      summaryZh,
      shortdesc,
      syntax: syntax.length > 460 ? `${syntax.slice(0, 457).replace(/\s+\S*$/, "")}…` : syntax,
      example: example.length > 260 ? `${example.slice(0, 257).replace(/\s+\S*$/, "")}…` : example,
      exampleComment: comment.slice(0, 200),
      aliases,
      related,
      docUrl,
    };
  })
  .sort((a, b) => a.name.localeCompare(b.name));

const functions = Object.entries(funcsReg.functions || {})
  .map(([name, def]) => {
    const scope = def.context === "stats" ? "stats" : "eval";
    return {
      name,
      scope,
      category: def.category || (scope === "stats" ? "statistical" : "evaluation"),
      syntax: def.syntax || `${name}(...)`,
      description: def.description || "",
      docUrl:
        scope === "stats"
          ? helpSnap.urls?.statistical_and_charting_functions ||
            "https://help.splunk.com/en/splunk-enterprise/search/spl-search-reference/10.0/statistical-and-charting-functions/statistical-and-charting-functions"
          : helpSnap.urls?.evaluation_functions ||
            "https://help.splunk.com/en/splunk-enterprise/search/spl-search-reference/10.0/evaluation-functions/evaluation-functions",
    };
  })
  .sort((a, b) => a.name.localeCompare(b.name));

const payload = {
  splunkVersion: cmdsReg.splunk_version || "10.0.1",
  commandCount: commands.length,
  functionCount: functions.length,
  officialUrls: helpSnap.urls || {},
  commands,
  functions,
  grammarCards: zhData.grammarCards || [],
  demos: zhData.demos || [],
};

fs.mkdirSync(path.dirname(outPath), { recursive: true });
const ts = `// AUTO-GENERATED by typescript/scripts/build-reference.mjs — DO NOT EDIT BY HAND.
// Sources: data/official_conf/searchbnf.conf, help_splunk_10_0_snapshot.json, data/registry/*.json, data/reference/cheatsheet_zh.json.
import type { IndexSchemaRecord } from "@spl-validator/core";

export interface ReferenceCommandEntry {
  name: string;
  type: "generating" | "streaming" | "transforming" | "dataset" | "orchestrating" | string;
  filtersEvents: boolean;
  summaryZh: string;
  shortdesc: string;
  syntax: string;
  example: string;
  exampleComment: string;
  aliases: string[];
  related: string[];
  docUrl: string;
}

export interface ReferenceFunctionEntry {
  name: string;
  scope: "eval" | "stats";
  category: string;
  syntax: string;
  description: string;
  docUrl: string;
}

export interface ReferenceGrammarCard {
  id: string;
  titleZh: string;
  titleEn: string;
  bodyZh: string;
  bodyEn: string;
}

export interface ReferenceDemoCase {
  id: string;
  category: string;
  titleZh: string;
  titleEn: string;
  summaryZh: string;
  summaryEn: string;
  spl: string;
  macrosConf: string;
  indexCatalog: IndexSchemaRecord[];
}

export interface ReferenceBundle {
  splunkVersion: string;
  commandCount: number;
  functionCount: number;
  officialUrls: Record<string, string>;
  commands: ReferenceCommandEntry[];
  functions: ReferenceFunctionEntry[];
  grammarCards: ReferenceGrammarCard[];
  demos: ReferenceDemoCase[];
}

export const REFERENCE_DATA: ReferenceBundle = ${JSON.stringify(payload, null, 2)};
`;

fs.writeFileSync(outPath, ts, "utf8");
console.log(
  `Built referenceData.ts -> ${commands.length} commands, ${functions.length} functions, ${payload.demos.length} demos (${(Buffer.byteLength(ts) / 1024).toFixed(1)} KB)`,
);
