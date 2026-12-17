// Role: Resolve classic command defaults, instance constraints and conflicting documented limits.
import registryData from "../generated/registryData.js";
import { DEFAULT_REGISTRY, type ClassicProfile, type Registry } from "../registry.js";
import type { Command } from "../ast.js";

export interface LimitDef {
  readonly limit: number;
  readonly config: string | null;
  readonly message: string;
}
export interface SemanticWarning {
  readonly message: string;
  readonly suggestion?: string;
}
export interface ResolvedLimit {
  key: string;
  value: number;
  unit: "rows" | "MB" | "fields" | "events" | "levels" | "bytes";
  source: string;
  baseline: number;
  /** Additional documented value, only present when instance configuration is unknown. */
  conflict?: number;
  /** Independent constraints, not substitutes for a command's per-row max. */
  constraints?: Readonly<Record<string, number>>;
  consequence?: "truncate" | "spill" | "stopAdding" | "evict" | "cap";
}

export const OFFICIAL_LIMITS: Readonly<Record<string, number>> = Object.freeze({ ...registryData.limits });
export const LIMITS: Readonly<Record<string, LimitDef>> = registryData.limitWarnings;
export const COMMAND_SEMANTICS: Readonly<Record<string, SemanticWarning>> = registryData.semanticWarnings;
export const LIMIT_CONFLICTS = registryData.conflicts;

function earlierDefaults(): Readonly<Record<string, number>> {
  const out = { ...OFFICIAL_LIMITS };
  for (const [key, value] of Object.entries(registryData.profile10_0)) {
    if (value === null) delete out[key];
    else out[key] = value;
  }
  return Object.freeze(out);
}
const DEFAULTS_10_0 = earlierDefaults();

export function profileLimits(profile?: ClassicProfile): Readonly<Record<string, number>> {
  return profile === "10.0" ? DEFAULTS_10_0 : OFFICIAL_LIMITS;
}
export function getLimit(key: string): LimitDef | undefined {
  return Object.hasOwn(LIMITS, key) ? LIMITS[key] : undefined;
}
export function getSemanticWarning(key: string): SemanticWarning | undefined {
  return Object.hasOwn(COMMAND_SEMANTICS, key) ? COMMAND_SEMANTICS[key] : undefined;
}

export function parseLimitSetting(key: string, raw: string): number | undefined {
  const text = raw.trim();
  if (registryData.booleanSettings.some((s) => s === key) && /^(true|false)$/i.test(text)) {
    return text.toLowerCase() === "true" ? 1 : 0;
  }
  if (key === "default.max_search_string_size") {
    const size = /^(\d+)\s*(B|KB|MB|GB)?$/i.exec(text);
    if (!size) return;
    const n = Number(size[1]) * 1024 ** ["B", "KB", "MB", "GB"].indexOf(size[2]?.toUpperCase() ?? "B");
    return Number.isSafeInteger(n) ? n : undefined;
  }
  if (text && Number.isFinite(Number(text))) return Number(text);
}

/** Only non-streaming anonymous union branches have a documented maxout. */
function unionHasBatchBranch(cmd: Command, registry: Registry): boolean {
  return (cmd.subsearches ?? (cmd.subsearch ? [cmd.subsearch] : [])).some((sub) =>
    sub.pipeline?.commands.some((step) => {
      const type = registry.getCommand(step.name)?.type;
      return type === "transforming" || type === "dataset" || type === "centralized";
    }),
  );
}

export function resolveLimit(
  cmd: Command,
  effectiveLimits: Readonly<Record<string, number>> = {},
  registry: Registry = DEFAULT_REGISTRY,
  role?: "predicate" | "scalar",
): ResolvedLimit | undefined {
  const def = registry.getCommand(cmd.name);
  const name = registry.canonicalCommandName(cmd.name);
  const key = role ? "subsearch" : name === "union" && unionHasBatchBranch(cmd, registry) ? "union" : def?.limit_key;
  if (!key) return;
  const warning = getLimit(key);
  if (!warning) return;
  const defaults = profileLimits(registry.profile);
  const read = (k: string) => effectiveLimits[k] ?? defaults[k]!;
  const val = (name: string) => {
    const raw = cmd.options[name];
    return raw !== undefined && /^\d+$/.test(String(raw)) ? Number(raw) : undefined;
  };
  const baseline = warning.limit;
  const base: ResolvedLimit = { key, value: baseline, baseline, unit: "rows", source: "command", consequence: "cap" };

  if (key === "join_subsearch" || key === "subsearch") {
    if (key === "join_subsearch" && !cmd.subsearch) return;
    const setting = key === "join_subsearch" ? "join.subsearch_maxout" : "subsearch.maxout";
    const rows = "searchresults.maxresultrows";
    const constraints = { [setting]: read(setting), [rows]: read(rows) };
    const source = read(setting) <= read(rows) ? setting : rows;
    const conflict = key === "subsearch" && effectiveLimits[setting] === undefined
      ? LIMIT_CONFLICTS["subsearch.maxout"].spec : undefined;
    return { ...base, value: read(source), source, constraints, conflict, consequence: "truncate" };
  }
  if (key === "makeresults") {
    const setting = "makeresults.maxresultrows";
    const source = effectiveLimits[setting] !== undefined ? setting : "searchresults.maxresultrows";
    return { ...base, source, value: read(source) };
  }
  if (key === "append" || key === "union") {
    const value = val("maxout");
    return { ...base, value: value ?? defaults[name + ".maxout"] ?? baseline,
      source: value === undefined ? "command" : "maxout", consequence: "truncate" };
  }
  if (key === "transaction") {
    const value = val("maxevents");
    const constraints: Record<string, number> = {};
    for (const option of ["maxopentxn", "maxopenevents"]) {
      constraints["transactions." + option] = val(option) ?? read("transactions." + option);
    }
    return { ...base, unit: "events", value: value ?? baseline, source: value === undefined ? "command" : "maxevents",
      constraints, consequence: "evict" };
  }
  if (key === "stats_memory" || key === "mvexpand") {
    const setting = name + ".max_mem_usage_mb";
    const source = key === "mvexpand" || effectiveLimits[setting] !== undefined ? setting : "default.max_mem_usage_mb";
    return { ...base, source, value: read(source), unit: "MB",
      consequence: key === "mvexpand" ? "truncate" : name === "eventstats" ? "stopAdding" : "spill" };
  }
  if (key === "correlate") {
    const source = "correlate.maxfields";
    return { ...base, source, unit: "fields", value: read(source) };
  }
  if (key === "sort" || key === "head" || key === "tail") {
    const first = cmd.args[0]?.value;
    if ("limit" in cmd.options || "count" in cmd.options || /^\d+$/.test(String(first))) return;
    return { ...base, unit: key === "sort" ? "rows" : "events" };
  }
  return base;
}
