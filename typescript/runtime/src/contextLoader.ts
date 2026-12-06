// Role: Filesystem adapters for loading ProjectContext (macros.conf, YAML macros, CSV headers, schemas, packs) and SPL rule files.
import fs from "node:fs";
import path from "node:path";
import {
  parseMacrosConf,
  parseCsvHeader,
  mergeProjectContexts,
  macroLookupKey,
  normalizeLookupKey,
} from "@spl-validator/core";
import type {
  MacroDefinition,
  LookupSchema,
  ProjectContext,
  RegistryPackDef,
} from "@spl-validator/core";

export interface ContextLoadArgs {
  macrosPaths?: string[];
  lookupPaths?: string[];
  schemaPaths?: string[];
  packPaths?: string[];
  repoDir?: string;
}

export interface ExtractedRule {
  filePath: string;
  relPath: string;
  kind: "spl" | "yaml";
  spl: string;
  ruleName?: string;
}

const SKIP_DIRS = new Set([".git", "node_modules", "dist", "build", ".venv", "__pycache__"]);

export function walkFiles(rootDir: string, exts: Set<string>): string[] {
  const out: string[] = [];
  const stack = [path.resolve(rootDir)];
  while (stack.length) {
    const dir = stack.pop()!;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const ent of entries) {
      if (ent.isDirectory()) {
        if (!SKIP_DIRS.has(ent.name)) stack.push(path.join(dir, ent.name));
      } else if (ent.isFile()) {
        const ext = path.extname(ent.name).toLowerCase();
        if (exts.has(ext)) out.push(path.join(dir, ent.name));
      }
    }
  }
  return out.sort();
}

/**
 * Lightweight YAML scalar/block extractor for Splunk detection (`search:`) and macro (`name:`, `definition:`, `arguments:`) files.
 * Keeps @spl-validator/runtime zero-dependency while faithfully handling folded/literal YAML block scalars.
 */
export function extractYamlField(content: string, fieldName: string): string | null {
  const lines = content.split(/\r?\n/);
  const prefixRe = new RegExp(`^${fieldName}:\\s*(.*)$`);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const m = prefixRe.exec(line);
    if (!m) continue;
    const rest = m[1]!.trim();
    if (rest === "|" || rest === "|-" || rest === "|+" || rest === ">" || rest === ">-" || rest === ">+") {
      const folded = rest.startsWith(">");
      const blockLines: string[] = [];
      let baseIndent: number | null = null;
      for (let j = i + 1; j < lines.length; j++) {
        const next = lines[j]!;
        if (!next.trim()) {
          blockLines.push("");
          continue;
        }
        const indent = next.length - next.trimStart().length;
        if (indent === 0) break;
        if (baseIndent === null) baseIndent = indent;
        if (indent < baseIndent) break;
        blockLines.push(next.slice(baseIndent));
      }
      while (blockLines.length && blockLines[blockLines.length - 1] === "") blockLines.pop();
      return folded ? blockLines.join(" ").trim() : blockLines.join("\n");
    }
    if (!rest) return null;
    if ((rest.startsWith('"') && rest.endsWith('"')) || (rest.startsWith("'") && rest.endsWith("'"))) {
      const inner = rest.slice(1, -1);
      return rest.startsWith('"') ? inner.replace(/\\"/g, '"').replace(/\\n/g, "\n").replace(/\\\\/g, "\\") : inner.replace(/''/g, "'");
    }
    return rest;
  }
  return null;
}

export function extractYamlStringList(content: string, fieldName: string): string[] {
  const lines = content.split(/\r?\n/);
  const prefixRe = new RegExp(`^${fieldName}:\\s*(.*)$`);
  for (let i = 0; i < lines.length; i++) {
    const m = prefixRe.exec(lines[i]!);
    if (!m) continue;
    const rest = m[1]!.trim();
    if (rest.startsWith("[") && rest.endsWith("]")) {
      return rest
        .slice(1, -1)
        .split(",")
        .map((s) => s.trim().replace(/^["']|["']$/g, ""))
        .filter(Boolean);
    }
    const items: string[] = [];
    for (let j = i + 1; j < lines.length; j++) {
      const next = lines[j]!;
      const itemM = /^\s+-\s+(.+)$/.exec(next);
      if (itemM) {
        items.push(itemM[1]!.trim().replace(/^["']|["']$/g, ""));
      } else if (next.trim() && !next.startsWith(" ") && !next.startsWith("\t")) {
        break;
      }
    }
    return items;
  }
  return [];
}

export function loadMacrosFromPath(targetPath: string): Record<string, MacroDefinition> {
  const resolved = path.resolve(targetPath);
  if (!fs.existsSync(resolved)) {
    throw new Error(`Macros path not found: ${targetPath}`);
  }
  const stat = fs.statSync(resolved);
  const out: Record<string, MacroDefinition> = {};

  const loadSingleFile = (fp: string) => {
    const content = fs.readFileSync(fp, "utf8");
    const ext = path.extname(fp).toLowerCase();
    if (ext === ".conf" || path.basename(fp).toLowerCase() === "macros.conf") {
      Object.assign(out, parseMacrosConf(content, fp));
    } else if (ext === ".yml" || ext === ".yaml") {
      const name = extractYamlField(content, "name");
      const definition = extractYamlField(content, "definition");
      if (name && definition !== null) {
        const args = extractYamlStringList(content, "arguments");
        out[macroLookupKey(name, args.length)] = { name, args, definition, source: fp };
      }
    } else if (ext === ".json") {
      const parsed = JSON.parse(content) as Record<string, MacroDefinition>;
      for (const [k, v] of Object.entries(parsed)) {
        out[macroLookupKey(v.name || k, v.args?.length ?? 0)] = { ...v, source: fp };
      }
    }
  };

  if (stat.isFile()) {
    loadSingleFile(resolved);
  } else if (stat.isDirectory()) {
    for (const fp of walkFiles(resolved, new Set([".conf", ".yml", ".yaml", ".json"]))) {
      const base = path.basename(fp).toLowerCase();
      if (base.endsWith(".conf") && base !== "macros.conf") continue;
      loadSingleFile(fp);
    }
  }
  return out;
}

export function loadLookupsFromPath(targetPath: string): Record<string, LookupSchema> {
  const resolved = path.resolve(targetPath);
  if (!fs.existsSync(resolved)) {
    throw new Error(`Lookup path not found: ${targetPath}`);
  }
  const stat = fs.statSync(resolved);
  const out: Record<string, LookupSchema> = {};

  const loadCsv = (fp: string) => {
    // Read only first 16KB to extract CSV header without loading huge CSV bodies
    const fd = fs.openSync(fp, "r");
    const buf = Buffer.alloc(16384);
    const bytes = fs.readSync(fd, buf, 0, buf.length, 0);
    fs.closeSync(fd);
    const head = buf.subarray(0, bytes).toString("utf8");
    const base = path.basename(fp);
    const schema = parseCsvHeader(head, base, fp);
    out[normalizeLookupKey(base)] = schema;
  };

  if (stat.isFile()) {
    loadCsv(resolved);
  } else if (stat.isDirectory()) {
    for (const fp of walkFiles(resolved, new Set([".csv"]))) {
      loadCsv(fp);
    }
  }
  return out;
}

export function loadSchemaFieldsFromPath(targetPath: string): string[] {
  const resolved = path.resolve(targetPath);
  if (!fs.existsSync(resolved)) {
    throw new Error(`Schema file not found: ${targetPath}`);
  }
  const parsed = JSON.parse(fs.readFileSync(resolved, "utf8")) as unknown;
  if (Array.isArray(parsed)) return parsed.map(String);
  if (parsed && typeof parsed === "object" && "fields" in parsed && Array.isArray((parsed as { fields: unknown }).fields)) {
    return (parsed as { fields: unknown[] }).fields.map(String);
  }
  throw new Error(`Schema JSON must be an array or { "fields": [...] }: ${targetPath}`);
}

export function loadPackFromPath(targetPath: string): RegistryPackDef {
  const resolved = path.resolve(targetPath);
  if (!fs.existsSync(resolved)) {
    throw new Error(`Pack file not found: ${targetPath}`);
  }
  const parsed = JSON.parse(fs.readFileSync(resolved, "utf8")) as RegistryPackDef;
  if (!parsed || typeof parsed !== "object") {
    throw new Error(`Invalid pack JSON: ${targetPath}`);
  }
  return { ...parsed, name: parsed.name ?? path.basename(resolved, ".json") };
}

export function loadProjectContext(args: ContextLoadArgs): ProjectContext {
  const contexts: ProjectContext[] = [];

  if (args.repoDir) {
    const repoResolved = path.resolve(args.repoDir);
    // Auto-discover standard macros.conf locations if none explicitly passed
    const candidates = [
      path.join(repoResolved, "macros.conf"),
      path.join(repoResolved, "default", "macros.conf"),
      path.join(repoResolved, "local", "macros.conf"),
    ];
    for (const c of candidates) {
      if (fs.existsSync(c)) contexts.push({ macros: loadMacrosFromPath(c) });
    }
    const macrosDir = path.join(repoResolved, "macros");
    if (fs.existsSync(macrosDir) && fs.statSync(macrosDir).isDirectory()) {
      contexts.push({ macros: loadMacrosFromPath(macrosDir) });
    }
  }

  for (const mp of args.macrosPaths ?? []) {
    contexts.push({ macros: loadMacrosFromPath(mp) });
  }
  for (const lp of args.lookupPaths ?? []) {
    contexts.push({ lookups: loadLookupsFromPath(lp) });
  }
  for (const sp of args.schemaPaths ?? []) {
    contexts.push({ schemaFields: loadSchemaFieldsFromPath(sp) });
  }
  for (const pp of args.packPaths ?? []) {
    contexts.push({ customPacks: [loadPackFromPath(pp)] });
  }

  return mergeProjectContexts(...contexts);
}

export function extractRuleFromFile(filePath: string, baseDir?: string): ExtractedRule | null {
  const resolved = path.resolve(filePath);
  const relPath = baseDir ? path.relative(path.resolve(baseDir), resolved) : resolved;
  const ext = path.extname(resolved).toLowerCase();
  const content = fs.readFileSync(resolved, "utf8");

  if (ext === ".spl") {
    return { filePath: resolved, relPath, kind: "spl", spl: content.trimEnd() };
  }
  if (ext === ".yml" || ext === ".yaml") {
    const spl = extractYamlField(content, "search");
    if (!spl) return null;
    const ruleName = extractYamlField(content, "name") ?? undefined;
    return { filePath: resolved, relPath, kind: "yaml", spl, ruleName };
  }
  return null;
}

export function discoverRuleFiles(rootDir: string): ExtractedRule[] {
  const resolved = path.resolve(rootDir);
  const files = fs.statSync(resolved).isFile()
    ? [resolved]
    : walkFiles(resolved, new Set([".spl", ".yml", ".yaml"]));
  const rules: ExtractedRule[] = [];
  for (const fp of files) {
    const rule = extractRuleFromFile(fp, fs.statSync(resolved).isDirectory() ? resolved : path.dirname(resolved));
    if (rule) rules.push(rule);
  }
  return rules;
}
