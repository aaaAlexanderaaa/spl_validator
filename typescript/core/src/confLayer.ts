// Role: Official Splunk default + local .conf layering parser/merger (limits.conf, macros.conf, props.conf, commands.conf).
import { profileLimits, parseLimitSetting } from "./analyzer/limitsSemantic.js";
import registryData from "./generated/registryData.js";
import { DEFAULT_PROFILE, type ClassicProfile } from "./registry.js";
import { parseMacrosConf } from "./context.js";
import type { MacroDefinition, ProjectContext } from "./context.js";
import type { CommandDefJson, RegistryPackDef } from "./registry.js";

export type ConfStanzas = Record<string, Record<string, string>>;

export interface ConfOverrideEntry {
  file: string;
  stanza: string;
  key: string;
  defaultValue?: string;
  overrideValue: string;
}

export interface ConfLayerInput {
  /** Built-in or baseline official default .conf text. */
  defaultText?: string;
  /** User local .conf override text (wins per stanza + key). */
  localText?: string;
}

export interface ConfLayerBundle {
  limits?: ConfLayerInput;
  macros?: ConfLayerInput;
  props?: ConfLayerInput;
  commands?: ConfLayerInput;
}

export interface ResolvedConfLayers {
  effectiveLimits: Record<string, number>;
  /** Actual caller-supplied keys, excluding inherited values and synthetic defaults. */
  configuredLimits?: Record<string, number>;
  macros: Record<string, MacroDefinition>;
  propsFieldsByStanza: Record<string, string[]>;
  customCommandsPack?: RegistryPackDef;
  overrides: ConfOverrideEntry[];
}

/**
 * Parse a Splunk INI `.conf` file supporting `[stanza]`, `#`/`;` comments, and trailing `\` line continuations.
 */
export function parseSplunkConf(text: string): ConfStanzas {
  const stanzas: ConfStanzas = Object.create(null);
  if (!text.trim()) return stanzas;

  let currentStanza: string | null = null;
  let activeKey: string | null = null;
  let continuing = false;

  for (const rawLine of text.split(/\r?\n/)) {
    if (continuing && currentStanza && activeKey !== null) {
      const hasMore = rawLine.endsWith("\\");
      const piece = hasMore ? rawLine.slice(0, -1) : rawLine;
      stanzas[currentStanza]![activeKey] = `${stanzas[currentStanza]![activeKey]}\n${piece}`;
      continuing = hasMore;
      continue;
    }

    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith("#") || trimmed.startsWith(";")) continue;

    const header = /^\[([^\]]+)\]$/.exec(trimmed);
    if (header) {
      currentStanza = header[1]!.trim();
      if (!stanzas[currentStanza]) stanzas[currentStanza] = Object.create(null);
      activeKey = null;
      continuing = false;
      continue;
    }

    if (!currentStanza) continue;
    const eqIdx = rawLine.indexOf("=");
    if (eqIdx === -1) continue;
    const key = rawLine.slice(0, eqIdx).trim();
    let val = rawLine.slice(eqIdx + 1).trimStart();
    if (val.endsWith("\\")) {
      val = val.slice(0, -1);
      continuing = true;
    } else {
      continuing = false;
    }
    stanzas[currentStanza]![key] = val;
    activeKey = key;
  }
  return stanzas;
}

export function formatSplunkConf(stanzas: ConfStanzas): string {
  const parts: string[] = [];
  for (const stanzaName of Object.keys(stanzas)) {
    const kv = stanzas[stanzaName]!;
    const keys = Object.keys(kv);
    if (!keys.length) continue;
    parts.push(`[${stanzaName}]`);
    for (const k of keys) {
      const v = String(kv[k] ?? "").replace(/\r?\n/g, "\\\n");
      parts.push(`${k} = ${v}`);
    }
    parts.push("");
  }
  return parts.join("\n").trimEnd() + (parts.length ? "\n" : "");
}

export function mergeConfLayers(
  file: string,
  defaultText?: string,
  localText?: string,
): { merged: ConfStanzas; overrides: ConfOverrideEntry[] } {
  const base = parseSplunkConf(defaultText ?? "");
  const local = parseSplunkConf(localText ?? "");
  const merged: ConfStanzas = Object.create(null);
  const overrides: ConfOverrideEntry[] = [];

  for (const [stanza, kv] of Object.entries(base)) {
    merged[stanza] = { ...kv };
  }
  for (const [stanza, kv] of Object.entries(local)) {
    if (!merged[stanza]) merged[stanza] = Object.create(null);
    for (const [k, v] of Object.entries(kv)) {
      const prev = base[stanza]?.[k];
      if (prev !== v) {
        overrides.push({
          file,
          stanza,
          key: k,
          ...(prev !== undefined ? { defaultValue: prev } : {}),
          overrideValue: v,
        });
      }
      merged[stanza]![k] = v;
    }
  }
  return { merged, overrides };
}

/** Render only valid limits.conf settings. Command options are not stanzas. */
export function getDefaultLimitsConfText(profile: ClassicProfile = DEFAULT_PROFILE): string {
  const stanzas: ConfStanzas = Object.create(null);
  for (const [compound, val] of Object.entries(profileLimits(profile))) {
    if (registryData.commandDefaults.some((s) => s === compound)) continue;
    const [stanza, key] = compound.split(".");
    if (!stanza || !key) continue;
    if (!stanzas[stanza]) stanzas[stanza] = {};
    const isBool = registryData.booleanSettings.some((s) => s === compound);
    stanzas[stanza]![key] = isBool ? String(Boolean(val)) : String(val) + (key === "max_search_string_size" ? "B" : "");
  }
  return `# Splunk Enterprise ${profile} reference, not the effective instance configuration\n` +
    "# [subsearch] maxout: Search Manual 10000 vs limits.conf spec 100; prefer local configuration.\n" +
    formatSplunkConf(stanzas);
}

export function getDefaultPropsConfText(): string {
  return `# Splunk default/props.conf (add search-time EXTRACT-*, FIELDALIAS-*, EVAL-*, LOOKUP-* in local/props.conf)\n[default]\nKV_MODE = auto\n`;
}

export function getDefaultCommandsConfText(): string {
  return `# Splunk default/commands.conf (register custom search commands in local/commands.conf)\n# Example:\n# [my_custom_cmd]\n# generating = false\n# streaming = true\n`;
}

export function extractPropsDeclaredFields(stanzas: ConfStanzas): Record<string, string[]> {
  const byStanza: Record<string, string[]> = {};

  for (const [stanza, kv] of Object.entries(stanzas)) {
    const fields = new Set<string>();
    for (const [rawKey, val] of Object.entries(kv)) {
      const key = rawKey.toUpperCase();
      if (key.startsWith("EXTRACT-")) {
        for (const m of val.matchAll(/\(\?<([A-Za-z_][A-Za-z0-9_.]*)>/g)) {
          fields.add(m[1]!);
        }
      } else if (key.startsWith("EVAL-")) {
        const fname = rawKey.slice(5).trim();
        if (fname) fields.add(fname);
      } else if (key.startsWith("FIELDALIAS-")) {
        for (const m of val.matchAll(/\bAS(?:NEW)?\s+([A-Za-z_][A-Za-z0-9_.]*)/gi)) {
          fields.add(m[1]!);
        }
      } else if (key.startsWith("LOOKUP-")) {
        const outPart = /\bOUTPUT(?:NEW)?\s+([\s\S]+)$/i.exec(val);
        if (outPart) {
          const tokens = outPart[1]!.split(/[,\s]+/).filter(Boolean);
          for (let i = 0; i < tokens.length; i++) {
            const tok = tokens[i]!;
            if (tok.toUpperCase() === "AS" && tokens[i + 1]) {
              fields.add(tokens[i + 1]!);
              i += 1;
            } else if (tokens[i + 1]?.toUpperCase() !== "AS") {
              fields.add(tok);
            }
          }
        }
      }
    }
    if (fields.size) {
      byStanza[stanza] = [...fields].sort();
    }
  }
  return byStanza;
}

export function extractCommandsPack(stanzas: ConfStanzas): RegistryPackDef | undefined {
  const commands: Record<string, Partial<CommandDefJson>> = {};
  for (const [stanza, kv] of Object.entries(stanzas)) {
    if (stanza === "default") continue;
    const lower = stanza.toLowerCase();
    const isGen = /^(true|1|t|yes)$/i.test(kv["generating"] ?? kv["GENERATING"] ?? "");
    commands[lower] = {
      name: lower,
      type: isGen ? "generating" : "streaming",
    };
  }
  if (!Object.keys(commands).length) return undefined;
  return { name: "local_commands_conf", commands };
}

export function resolveConfLayers(bundle?: ConfLayerBundle, profile: ClassicProfile = DEFAULT_PROFILE): ResolvedConfLayers {
  const overrides: ConfOverrideEntry[] = [];

  // 1. limits.conf
  const limitsRes = mergeConfLayers(
    "limits.conf",
    bundle?.limits?.defaultText ?? getDefaultLimitsConfText(profile),
    bundle?.limits?.localText,
  );
  overrides.push(...limitsRes.overrides);
  const configuredLimits: Record<string, number> = {};
  const supplied = bundle?.limits?.defaultText !== undefined
    ? limitsRes.merged : parseSplunkConf(bundle?.limits?.localText ?? "");
  for (const [stanza, kv] of Object.entries(supplied)) {
    for (const [k, v] of Object.entries(kv)) {
      const compound = `${stanza}.${k}`.toLowerCase();
      if (registryData.commandDefaults.some((s) => s === compound)) continue;
      const n = parseLimitSetting(compound, v);
      if (n !== undefined) configuredLimits[compound] = n;
    }
  }
  const effectiveLimits = { ...profileLimits(profile), ...configuredLimits };
  if (profile !== "10.0" && configuredLimits["makeresults.maxresultrows"] === undefined) {
    effectiveLimits["makeresults.maxresultrows"] = effectiveLimits["searchresults.maxresultrows"]!;
  }

  // 2. macros.conf
  const macrosRes = mergeConfLayers(
    "macros.conf",
    bundle?.macros?.defaultText,
    bundle?.macros?.localText,
  );
  overrides.push(...macrosRes.overrides);
  const macros = parseMacrosConf(formatSplunkConf(macrosRes.merged), "conf:macros.conf");

  // 3. props.conf
  const propsRes = mergeConfLayers(
    "props.conf",
    bundle?.props?.defaultText ?? getDefaultPropsConfText(),
    bundle?.props?.localText,
  );
  overrides.push(...propsRes.overrides);
  const propsFieldsByStanza = extractPropsDeclaredFields(propsRes.merged);

  // 4. commands.conf
  const cmdsRes = mergeConfLayers(
    "commands.conf",
    bundle?.commands?.defaultText ?? getDefaultCommandsConfText(),
    bundle?.commands?.localText,
  );
  overrides.push(...cmdsRes.overrides);
  const customCommandsPack = extractCommandsPack(cmdsRes.merged);

  return {
    effectiveLimits,
    configuredLimits,
    macros,
    propsFieldsByStanza,
    ...(customCommandsPack ? { customCommandsPack } : {}),
    overrides,
  };
}

export function confLayersToProjectContext(bundle?: ConfLayerBundle, profile?: ClassicProfile): {
  context: ProjectContext;
  resolved: ResolvedConfLayers;
} {
  const resolved = resolveConfLayers(bundle, profile);
  const declaredFields = new Set<string>();
  for (const list of Object.values(resolved.propsFieldsByStanza)) {
    for (const f of list) declaredFields.add(f);
  }
  const context: ProjectContext = {
    ...(Object.keys(resolved.configuredLimits ?? {}).length ? { effectiveLimits: resolved.configuredLimits } : {}),
    ...(Object.keys(resolved.macros).length ? { macros: resolved.macros } : {}),
    ...(declaredFields.size ? { schemaFields: [...declaredFields] } : {}),
    ...(resolved.customCommandsPack ? { customPacks: [resolved.customCommandsPack] } : {}),
  };
  return { context, resolved };
}
