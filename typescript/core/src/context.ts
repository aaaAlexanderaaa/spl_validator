// Role: Serializable ProjectContext schema plus pure parsers for Splunk macros.conf and lookup CSV headers.
import type { RegistryPackDef } from "./registry.js";
import type { ConfLayerBundle } from "./confLayer.js";
import type { IndexSchemaRecord } from "./indexCatalog.js";

export interface MacroDefinition {
  /** Base macro name without any `(N)` arity suffix. */
  name: string;
  /** Ordered parameter names declared in `args = a, b`. */
  args: string[];
  /** Macro body text with optional `$arg$` placeholders. */
  definition: string;
  /** True when `iseval = true` / `1` in macros.conf. */
  iseval?: boolean;
  /** Optional `validation` expression from macros.conf. */
  validation?: string;
  /** Optional `errormsg` from macros.conf. */
  errormsg?: string;
  /** Optional provenance file or label (e.g. `default/macros.conf`). */
  source?: string;
}

export interface LookupSchema {
  name: string;
  fields: string[];
  source?: string;
}

export interface ProjectContext {
  /** Map keyed by `name` (0-arg) or `name(arity)` (parameterized). */
  macros?: Record<string, MacroDefinition>;
  /** Lookup definitions keyed by lowercase lookup/file name (with or without .csv). */
  lookups?: Record<string, LookupSchema>;
  /** Optional known event fields for schema-aware field diagnostics. */
  schemaFields?: string[];
  /** Built-in pack override (omit for defaults, pass [] for core-only). */
  enabledPacks?: string[];
  /** Custom command/alias/function packs merged immutably. */
  customPacks?: RegistryPackDef[];
  /** Official Splunk default + local .conf layering (limits.conf, macros.conf, props.conf, commands.conf). */
  confLayers?: ConfLayerBundle;
  /** Per-index × sourcetype observed/manual field catalog captured from Splunk Search Bar. */
  indexCatalog?: IndexSchemaRecord[];
  /** Resolved numeric limits.conf overrides (`stanza.key -> value`). */
  effectiveLimits?: Record<string, number>;
}

export function macroLookupKey(name: string, arity: number): string {
  const base = name.trim().toLowerCase();
  return arity > 0 ? `${base}(${arity})` : base;
}

/**
 * Parse a Splunk `macros.conf` INI file into a serializable macro map.
 * Supports multi-line backslash continuations, `[name(N)]` arity stanzas, `args`, `iseval`, `validation`, and `errormsg`.
 */
export function parseMacrosConf(content: string, source?: string): Record<string, MacroDefinition> {
  const result = new Map<string, MacroDefinition>();
  const lines = content.split(/\r?\n/);

  let currentStanza: string | null = null;
  let currentProps: Record<string, string> = {};
  let activeKey: string | null = null;
  let continuing = false;

  const commit = () => {
    if (!currentStanza) return;
    if (!("definition" in currentProps)) return;
    const arityMatch = /^(.+?)\((\d+)\)$/.exec(currentStanza.trim());
    const baseName = arityMatch ? arityMatch[1]!.trim() : currentStanza.trim();
    const declaredArity = arityMatch ? parseInt(arityMatch[2]!, 10) : 0;
    // The stanza suffix is authoritative. An unnumbered stanza ignores args;
    // keep empty parameter slots elsewhere so binding can reject malformed declarations.
    const rawArgs = declaredArity ? (currentProps["args"] ?? "").split(",").map((s) => s.trim()) : [];
    const isevalRaw = (currentProps["iseval"] ?? "").trim().toLowerCase();
    const iseval = isevalRaw === "true" || isevalRaw === "1" || isevalRaw === "t" || isevalRaw === "yes";

    const def: MacroDefinition = {
      name: baseName,
      args: rawArgs,
      definition: currentProps["definition"] ?? "",
      ...(iseval ? { iseval: true } : {}),
      ...(currentProps["validation"] ? { validation: currentProps["validation"] } : {}),
      ...(currentProps["errormsg"] ? { errormsg: currentProps["errormsg"] } : {}),
      ...(source ? { source } : {}),
    };
    result.set(macroLookupKey(baseName, declaredArity), def);
  };

  for (const rawLine of lines) {
    if (continuing && activeKey !== null) {
      const hasMore = rawLine.endsWith("\\");
      const piece = hasMore ? rawLine.slice(0, -1) : rawLine;
      currentProps[activeKey] = `${currentProps[activeKey]}\n${piece}`;
      continuing = hasMore;
      continue;
    }

    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith("#") || trimmed.startsWith(";")) continue;

    const header = /^\[([^\]]+)\]$/.exec(trimmed);
    if (header) {
      commit();
      currentStanza = header[1]!.trim();
      currentProps = {};
      activeKey = null;
      continuing = false;
      continue;
    }

    if (!currentStanza) continue;
    const eqIdx = rawLine.indexOf("=");
    if (eqIdx === -1) continue;
    const key = rawLine.slice(0, eqIdx).trim().toLowerCase();
    let val = rawLine.slice(eqIdx + 1).trimStart();
    if (val.endsWith("\\")) {
      val = val.slice(0, -1);
      continuing = true;
    } else {
      continuing = false;
    }
    currentProps[key] = val;
    activeKey = key;
  }

  commit();
  return Object.fromEntries(result);
}

/**
 * Parse only the header row of a lookup CSV string (RFC 4180 quotes supported).
 */
export function parseCsvHeader(content: string, lookupName: string, source?: string): LookupSchema {
  const firstLine = content.replace(/^\uFEFF/, "").split(/\r?\n/, 1)[0] ?? "";
  const fields: string[] = [];
  let cur = "";
  let inQuotes = false;

  for (let i = 0; i < firstLine.length; i++) {
    const ch = firstLine[i]!;
    if (inQuotes) {
      if (ch === '"' && firstLine[i + 1] === '"') {
        cur += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cur += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      const f = cur.trim();
      if (f) fields.push(f);
      cur = "";
    } else {
      cur += ch;
    }
  }
  const last = cur.trim();
  if (last) fields.push(last);

  const normalized = lookupName.trim();
  return { name: normalized, fields, ...(source ? { source } : {}) };
}

export function normalizeLookupKey(name: string): string {
  return name.trim().toLowerCase().replace(/\.csv$/i, "");
}

export function getLookupSchema(context: ProjectContext | undefined, lookupName: string): LookupSchema | undefined {
  if (!context?.lookups) return undefined;
  const raw = lookupName.trim().toLowerCase();
  const stripped = normalizeLookupKey(lookupName);
  return (
    context.lookups[lookupName] ??
    context.lookups[raw] ??
    context.lookups[stripped] ??
    context.lookups[`${stripped}.csv`]
  );
}

export function mergeProjectContexts(...contexts: Array<ProjectContext | undefined>): ProjectContext {
  const mergedMacros = new Map<string, MacroDefinition>();
  const mergedLookups: Record<string, LookupSchema> = {};
  const mergedSchema = new Set<string>();
  const customPacks: RegistryPackDef[] = [];
  const mergedCatalog: IndexSchemaRecord[] = [];
  const mergedLimits: Record<string, number> = {};
  let mergedConfLayers: ConfLayerBundle | undefined;
  let enabledPacks: string[] | undefined;

  for (const ctx of contexts) {
    if (!ctx) continue;
    if (ctx.macros) {
      for (const [k, v] of Object.entries(ctx.macros)) {
        const key = k.includes("(") ? k.toLowerCase() : macroLookupKey(v.name || k, v.args.length);
        mergedMacros.set(key, v);
      }
    }
    if (ctx.lookups) {
      for (const [k, v] of Object.entries(ctx.lookups)) {
        mergedLookups[normalizeLookupKey(k)] = v;
      }
    }
    if (ctx.schemaFields) {
      for (const f of ctx.schemaFields) mergedSchema.add(f);
    }
    if (ctx.enabledPacks !== undefined) {
      enabledPacks = [...ctx.enabledPacks];
    }
    if (ctx.customPacks) {
      customPacks.push(...ctx.customPacks);
    }
    if (ctx.indexCatalog) {
      mergedCatalog.push(...ctx.indexCatalog);
    }
    if (ctx.effectiveLimits) {
      Object.assign(mergedLimits, ctx.effectiveLimits);
    }
    if (ctx.confLayers) {
      mergedConfLayers = { ...(mergedConfLayers ?? {}), ...ctx.confLayers };
    }
  }

  return {
    ...(mergedMacros.size ? { macros: Object.fromEntries(mergedMacros) } : {}),
    ...(Object.keys(mergedLookups).length ? { lookups: mergedLookups } : {}),
    ...(mergedSchema.size ? { schemaFields: [...mergedSchema] } : {}),
    ...(enabledPacks !== undefined ? { enabledPacks } : {}),
    ...(customPacks.length ? { customPacks } : {}),
    ...(mergedCatalog.length ? { indexCatalog: mergedCatalog } : {}),
    ...(Object.keys(mergedLimits).length ? { effectiveLimits: mergedLimits } : {}),
    ...(mergedConfLayers ? { confLayers: mergedConfLayers } : {}),
  };
}
