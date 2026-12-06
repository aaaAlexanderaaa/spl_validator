// Role: Immutable SPL command, alias, function, and pack registry backed by compiled data/registry/*.json.
import registryData from "./generated/registryData.js";

export interface CommandDefJson {
  name: string;
  type: string;
  required_args: string[];
  optional_args: Record<string, string>;
  clauses: string[];
  limit_key: string | null;
  semantic_key: string | null;
  filters_events: boolean;
}

export interface FunctionDefJson {
  name: string;
  min_args: number;
  max_args: number | null;
  context: string;
  category: string;
  syntax: string;
}

export interface RegistryPackDef {
  name: string;
  description?: string;
  default_enabled?: boolean;
  commands?: Record<string, Partial<CommandDefJson>>;
  aliases?: Record<string, string>;
  functions?: Record<string, FunctionDefJson>;
}

export interface RegistryOptions {
  /** Built-in pack names to enable. Omit to use default_enabled packs; pass [] for core-only. */
  enabledPacks?: string[];
  /** Additional custom command/function packs merged immutably for this validation run. */
  customPacks?: RegistryPackDef[];
}

export interface Registry {
  readonly commands: Readonly<Record<string, CommandDefJson>>;
  readonly commandAliases: Readonly<Record<string, string>>;
  readonly functions: Readonly<Record<string, FunctionDefJson>>;
  readonly statsArityOverrides: Readonly<Record<string, FunctionDefJson>>;
  readonly generatingCommands: ReadonlySet<string>;
  readonly evalExpressionCommands: ReadonlySet<string>;
  readonly statsAggregationCommands: ReadonlySet<string>;
  readonly enabledPackNames: readonly string[];
  canonicalCommandName(name: string): string;
  getCommand(name: string): CommandDefJson | undefined;
  isGeneratingCommand(name: string): boolean;
  isKnownCommand(name: string): boolean;
  getFunction(name: string, context?: string): FunctionDefJson | undefined;
  isKnownFunction(name: string): boolean;
  validateFunctionArity(name: string, argCount: number, context?: string): string | undefined;
  validateFunctionContext(name: string, context: string): string | undefined;
}

interface RawRegistryPayload {
  coreCommands: Record<string, CommandDefJson>;
  coreAliases: Record<string, string>;
  packs: Record<string, RegistryPackDef>;
  functions: Record<string, FunctionDefJson>;
  statsArityOverrides: Record<string, FunctionDefJson>;
  evalExpressionCommands: readonly string[];
  statsAggregationCommands: readonly string[];
}

const rawData = registryData as unknown as RawRegistryPayload;
const PERCENTILE_PATTERN = /^(perc|p|exactperc|upperperc)(\d+)$/i;

function normalizeCommandDef(name: string, partial: Partial<CommandDefJson>): CommandDefJson {
  return {
    name: (partial.name ?? name).toLowerCase(),
    type: partial.type ?? "streaming",
    required_args: partial.required_args ? [...partial.required_args] : [],
    optional_args: partial.optional_args ? { ...partial.optional_args } : {},
    clauses: partial.clauses ? [...partial.clauses] : [],
    limit_key: partial.limit_key ?? null,
    semantic_key: partial.semantic_key ?? null,
    filters_events: partial.filters_events ?? false,
  };
}

export function createRegistry(options?: RegistryOptions): Registry {
  const commands: Record<string, CommandDefJson> = { ...rawData.coreCommands };
  const commandAliases: Record<string, string> = { ...rawData.coreAliases };
  const functions: Record<string, FunctionDefJson> = { ...rawData.functions };
  const statsArityOverrides: Record<string, FunctionDefJson> = { ...rawData.statsArityOverrides };
  const enabledPackNames: string[] = [];

  const packList: RegistryPackDef[] = [];
  if (options?.enabledPacks !== undefined) {
    for (const packName of options.enabledPacks) {
      const builtIn = rawData.packs[packName];
      if (builtIn) packList.push(builtIn);
    }
  } else {
    for (const builtIn of Object.values(rawData.packs)) {
      if (builtIn.default_enabled !== false) packList.push(builtIn);
    }
  }
  if (options?.customPacks) {
    packList.push(...options.customPacks);
  }

  for (const pack of packList) {
    enabledPackNames.push(pack.name);
    for (const [k, def] of Object.entries(pack.commands ?? {})) {
      const lower = k.toLowerCase();
      commands[lower] = normalizeCommandDef(lower, def);
    }
    for (const [alias, target] of Object.entries(pack.aliases ?? {})) {
      commandAliases[alias.toLowerCase()] = target.toLowerCase();
    }
    for (const [fnName, fnDef] of Object.entries(pack.functions ?? {})) {
      functions[fnName.toLowerCase()] = fnDef;
    }
  }

  const generatingCommands = new Set(
    Object.values(commands)
      .filter((c) => c.type === "generating")
      .map((c) => c.name.toLowerCase()),
  );
  const evalExpressionCommands = new Set(rawData.evalExpressionCommands.map((s) => s.toLowerCase()));
  const statsAggregationCommands = new Set(rawData.statsAggregationCommands.map((s) => s.toLowerCase()));

  const canonicalCommandName = (name: string): string => {
    const k = name.toLowerCase();
    return commandAliases[k] ?? k;
  };

  const getCommand = (name: string): CommandDefJson | undefined => {
    const canonical = canonicalCommandName(name);
    return commands[canonical];
  };

  const getFunction = (name: string, context?: string): FunctionDefJson | undefined => {
    const key = name.toLowerCase();
    if (context === "stats" && statsArityOverrides[key]) {
      return statsArityOverrides[key];
    }
    const func = functions[key];
    if (func) {
      if (context === "eval" && func.context !== "eval" && func.context !== "both") return undefined;
      if (context === "stats" && func.context !== "stats" && func.context !== "both") return undefined;
      return func;
    }
    if (context === undefined || context === "stats") {
      const m = PERCENTILE_PATTERN.exec(name);
      if (m) {
        const percentile = parseInt(m[2]!, 10);
        if (percentile >= 0 && percentile <= 100) {
          return {
            name: key,
            min_args: 1,
            max_args: 1,
            context: "stats",
            category: "statistical",
            syntax: `${m[1]!.toLowerCase()}<0-100>(<field>)`,
          };
        }
      }
    }
    return undefined;
  };

  return Object.freeze({
    commands: Object.freeze(commands),
    commandAliases: Object.freeze(commandAliases),
    functions: Object.freeze(functions),
    statsArityOverrides: Object.freeze(statsArityOverrides),
    generatingCommands,
    evalExpressionCommands,
    statsAggregationCommands,
    enabledPackNames: Object.freeze(enabledPackNames),
    canonicalCommandName,
    getCommand,
    isGeneratingCommand: (name: string) => {
      const cmd = getCommand(name);
      return cmd !== undefined && cmd.type === "generating";
    },
    isKnownCommand: (name: string) => canonicalCommandName(name) in commands,
    getFunction,
    isKnownFunction: (name: string) => getFunction(name) !== undefined,
    validateFunctionArity: (name: string, argCount: number, context?: string): string | undefined => {
      if (getFunction(name) === undefined) return undefined;
      const func = getFunction(name, context);
      if (func === undefined) return undefined;
      if (argCount < func.min_args) {
        if (func.min_args === func.max_args) {
          return `Function '${name}' requires exactly ${func.min_args} argument(s), got ${argCount}`;
        }
        return `Function '${name}' requires at least ${func.min_args} argument(s), got ${argCount}`;
      }
      if (func.max_args !== null && argCount > func.max_args) {
        return `Function '${name}' accepts at most ${func.max_args} argument(s), got ${argCount}`;
      }
      return undefined;
    },
    validateFunctionContext: (name: string, context: string): string | undefined => {
      if (getFunction(name) === undefined) return undefined;
      if (getFunction(name, context) === undefined) {
        return `Function '${name}' cannot be used in ${context} context`;
      }
      return undefined;
    },
  });
}

export const DEFAULT_REGISTRY: Registry = createRegistry();

export function getCommand(name: string, registry: Registry = DEFAULT_REGISTRY): CommandDefJson | undefined {
  return registry.getCommand(name);
}

export function isGeneratingCommand(name: string, registry: Registry = DEFAULT_REGISTRY): boolean {
  return registry.isGeneratingCommand(name);
}

export function isKnownCommand(name: string, registry: Registry = DEFAULT_REGISTRY): boolean {
  return registry.isKnownCommand(name);
}

export function getFunction(
  name: string,
  context?: string,
  registry: Registry = DEFAULT_REGISTRY,
): FunctionDefJson | undefined {
  return registry.getFunction(name, context);
}

export function isKnownFunction(name: string, registry: Registry = DEFAULT_REGISTRY): boolean {
  return registry.isKnownFunction(name);
}

export function validateFunctionArity(
  name: string,
  argCount: number,
  context?: string,
  registry: Registry = DEFAULT_REGISTRY,
): string | undefined {
  return registry.validateFunctionArity(name, argCount, context);
}

export function validateFunctionContext(
  name: string,
  context: string,
  registry: Registry = DEFAULT_REGISTRY,
): string | undefined {
  return registry.validateFunctionContext(name, context);
}

export function evalExpressionCommands(registry: Registry = DEFAULT_REGISTRY): ReadonlySet<string> {
  return registry.evalExpressionCommands;
}

export function statsAggregationCommands(registry: Registry = DEFAULT_REGISTRY): ReadonlySet<string> {
  return registry.statsAggregationCommands;
}

export function generatingCommandsSet(registry: Registry = DEFAULT_REGISTRY): ReadonlySet<string> {
  return registry.generatingCommands;
}

export function listBuiltInPacks(): readonly string[] {
  return Object.keys(rawData.packs).sort();
}
