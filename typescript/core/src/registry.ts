// Role: Immutable SPL command, alias, function, and pack registry backed by compiled data/registry/*.json.
import registryData from "./generated/registryData.js";

export interface CommandDefJson {
  readonly name: string;
  readonly type: string;
  readonly required_args: readonly string[];
  readonly optional_args: Readonly<Record<string, string>>;
  readonly clauses: readonly string[];
  readonly limit_key: string | null;
  readonly semantic_key: string | null;
  readonly filters_events: boolean;
}

export interface FunctionDefJson {
  readonly name: string;
  readonly min_args: number;
  readonly max_args: number | null;
  readonly context: string;
  readonly category: string;
  readonly syntax: string;
  readonly pair_offset?: number;
}

export interface RegistryPackDef {
  name: string;
  description?: string;
  default_enabled?: boolean;
  commands?: Record<string, Partial<CommandDefJson>>;
  aliases?: Record<string, string>;
  functions?: Record<string, FunctionDefJson>;
}

export type ClassicProfile = "10.4.4" | "10.0";

export interface RegistryOptions {
  /** Classic SPL only. 10.0 selects the earlier configuration baseline. */
  profile?: ClassicProfile;
  /** Built-in pack names to enable. Omit to use default_enabled packs; pass [] for core-only. */
  enabledPacks?: string[];
  /** Additional custom command/function packs merged immutably for this validation run. */
  customPacks?: RegistryPackDef[];
}

export interface Registry {
  readonly profile?: ClassicProfile;
  readonly dialect?: "classic";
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

/** Called only for generated data and owned copies, never a caller's mutable objects. */
function freezeOwned<T>(object: T): T {
  if (object !== null && typeof object === "object" && !Object.isFrozen(object)) {
    for (const item of Object.values(object)) freezeOwned(item);
    Object.freeze(object);
  }
  return object;
}

// Freezing a native Set still permits add/delete. The backing collection never escapes,
// including as the third argument to forEach.
function readonlySet(values: Iterable<string>): ReadonlySet<string> {
  const inner = new Set(values);
  const view: ReadonlySet<string> = {
    get size() { return inner.size; },
    has: (v) => inner.has(v),
    values: () => inner.values(),
    keys: () => inner.keys(),
    entries: () => inner.entries(),
    [Symbol.iterator]: () => inner[Symbol.iterator](),
    forEach(fn, self) { for (const value of inner) fn.call(self, value, value, view); },
  };
  return Object.freeze(view);
}

const rawData = freezeOwned(registryData) as unknown as RawRegistryPayload;
const percentile = registryData.percentiles;
const rankPattern = percentile.fractional ? "\\d+(?:\\.\\d+)?" : "\\d+";
const PERCENTILE_PATTERN = new RegExp("^(" + percentile.prefixes.join("|") + ")(" + rankPattern + ")$", "i");
export const DEFAULT_PROFILE: ClassicProfile = registryData.splunkVersion;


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
  const profile = options?.profile ?? DEFAULT_PROFILE;
  const commands: Record<string, CommandDefJson> = Object.assign(Object.create(null), rawData.coreCommands);
  if (profile === "10.0") {
    const { splunk_federated_provider: _, ...optional_args } = commands.search!.optional_args;
    commands.search = { ...commands.search!, optional_args };
    commands.makeresults = { ...commands.makeresults!, limit_key: null };
  }
  const commandAliases: Record<string, string> = Object.assign(Object.create(null), rawData.coreAliases);
  const functions: Record<string, FunctionDefJson> = Object.assign(Object.create(null), rawData.functions);
  const statsArityOverrides: Record<string, FunctionDefJson> = Object.assign(Object.create(null), rawData.statsArityOverrides);
  const enabledPackNames: string[] = [];

  const packList: RegistryPackDef[] = [];
  if (options?.enabledPacks !== undefined) {
    for (const packName of options.enabledPacks) {
      const builtIn = rawData.packs[packName];
      if (builtIn && Object.hasOwn(rawData.packs, packName)) packList.push(builtIn);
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
      const key = fnName.toLowerCase();
      const { name, min_args, max_args, category, context, syntax, pair_offset } = fnDef;
      functions[key] = { name, min_args, max_args, category, context, syntax,
        ...(pair_offset === undefined ? {} : { pair_offset }) };
      if (fnDef.context !== "eval") delete statsArityOverrides[key];
    }
  }

  const generatingCommands = readonlySet(
    Object.values(commands)
      .filter((c) => c.type === "generating")
      .map((c) => c.name.toLowerCase()),
  );
  const evalExpressionCommands = readonlySet(rawData.evalExpressionCommands.map((s) => s.toLowerCase()));
  const statsAggregationCommands = readonlySet(rawData.statsAggregationCommands.map((s) => s.toLowerCase()));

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
        const rank = Number(m[2]);
        if (rank >= percentile.min && rank <= percentile.max) {
          return Object.freeze({
            name: key,
            min_args: 1,
            max_args: 1,
            context: "stats",
            category: "statistical",
            syntax: `${m[1]!.toLowerCase()}<0-100>(<field>)`,
          });
        }
      }
    }
    return undefined;
  };

  return Object.freeze({
    profile,
    dialect: "classic" as const,
    commands: freezeOwned(commands),
    commandAliases: Object.freeze(commandAliases),
    functions: freezeOwned(functions),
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
      if (func.pair_offset !== undefined && (argCount - func.pair_offset) % 2 !== 0) {
        return `Function '${name}' requires complete argument pairs, got ${argCount} argument(s)`;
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
