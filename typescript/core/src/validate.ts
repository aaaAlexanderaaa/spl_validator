// Role: Own one request's profile, expanded syntax tree, scoped checks and original-source public views.
import { Lexer } from "./lexer.js";
import { TokenType, type Position } from "./tokens.js";
import { createValidationResult, addError, addWarning, Severity, type ValidationResult } from "./models/result.js";
import { prepareSource } from "./preprocess.js";
import { positionIndex } from "./fidelity.js";
import { parseSimple } from "./parseSimple.js";
import { validateSequence } from "./analyzer/sequence.js";
import { validateAllSubsearches } from "./analyzer/subsearch.js";
import { checkSuggestions } from "./analyzer/suggestions.js";
import { trackFields } from "./analyzer/fields.js";
import { validateCommands } from "./validateCommands.js";
import { validateLimits, validateTextBudget } from "./validateLimits.js";
import { validateFunctions } from "./validateFunctions.js";
import { validateSemantics } from "./validateSemantics.js";
import { finalizeDiagnostics } from "./diagnosticsCatalog.js";
import { createRegistry, DEFAULT_PROFILE, DEFAULT_REGISTRY } from "./registry.js";
import type { ClassicProfile, Registry, RegistryOptions } from "./registry.js";
import { getLookupSchema, mergeProjectContexts, type ProjectContext } from "./context.js";
import { confLayersToProjectContext } from "./confLayer.js";
import { resolveCatalogFieldsForQuery } from "./indexCatalog.js";
import { expandMacros, remapExpandedOffset } from "./macros/expander.js";
import { analyzeLineage, lineageForScope } from "./analyzer/lineage.js";
import { parseLookupClause } from "./analyzer/lineageExtractors.js";
import { analyzeOutputSchema, remapOutputSchemaOffsets } from "./analyzer/outputSchema.js";
import { analyzeFilters } from "./analyzer/filterTree.js";
import { remapFilterNodeOffsets } from "./analyzer/filterTreeTypes.js";
import { analyzeOptimizations } from "./analyzer/optimizer.js";
import { suggestFixes } from "./analyzer/autofix.js";
import type { Pipeline, SubsearchRole } from "./ast.js";

export interface ValidateOptions {
  strict?: boolean;
  schemaFields?: Set<string> | null;
  schemaMissingSeverity?: "error" | "warning";
  registry?: Registry;
  registryOptions?: RegistryOptions;
  profile?: ClassicProfile;
  context?: ProjectContext;
  strictMacros?: boolean;
  /** Local analysis budget, not the instance's max_macro_depth. */
  maxMacroDepth?: number;
  /** In an editor only, distinguish a final empty stage from invalid submitted SPL. */
  liveEditing?: boolean;
  /** Suppress fix generation, including during semantic revalidation of a proposed edit. */
  skipFixes?: boolean;
}

function resolveRegistry(options: ValidateOptions, context?: ProjectContext): Registry {
  if (options.registry) return options.registry;
  const profile = options.profile ?? options.registryOptions?.profile ?? DEFAULT_PROFILE;
  const enabledPacks = options.registryOptions?.enabledPacks ?? context?.enabledPacks;
  const customPacks = [...(context?.customPacks ?? []), ...(options.registryOptions?.customPacks ?? [])];
  return enabledPacks === undefined && !customPacks.length && profile === DEFAULT_PROFILE
    ? DEFAULT_REGISTRY : createRegistry({ profile, enabledPacks, customPacks });
}

function validateLookupSchemas(
  pipeline: Pipeline, source: string, context: ProjectContext | undefined, result: ValidationResult, registry: Registry,
): void {
  if (!context?.lookups) return;
  for (const cmd of pipeline.commands) {
    if (registry.canonicalCommandName(cmd.name) !== "lookup") continue;
    const { table, keys, outputs } = parseLookupClause(source, cmd);
    const schema = table && getLookupSchema(context, table);
    if (!schema || !schema.fields.length) continue;
    const available = new Set(schema.fields.map(f => f.toLowerCase()));
    for (const field of new Set([...keys, ...outputs].map(k => k.lookupCol))) {
      if (available.has(field.toLowerCase())) continue;
      addWarning(result, "LKP001",
        `Lookup '${schema.name}' does not define column '${field}' (available: ${schema.fields.join(", ")})`,
        cmd.start, cmd.end, `Check the header row of '${schema.name}' or fix the column name.`,
        { reasonId: "lookup.missingColumn", params: { target: schema.name, field, fields: schema.fields } });
    }
  }
}

interface Scope {
  pipeline: Pipeline;
  role?: SubsearchRole;
  depth: number;
  id: string;
}

/** Legacy first-child and ordered child-list views always refer to the same branch. Visit it once. */
function* scopes(root: Pipeline): Generator<Scope> {
  const pending: Scope[] = [{ pipeline: root, depth: 0, id: "root" }];
  while (pending.length) {
    const scope = pending.pop()!;
    yield scope;
    const commands = scope.pipeline.commands;
    for (let i = commands.length - 1; i >= 0; i--) {
      const cmd = commands[i]!;
      const children = cmd.subsearches ?? (cmd.subsearch ? [cmd.subsearch] : []);
      for (let j = children.length - 1; j >= 0; j--) {
        const { pipeline, role } = children[j]!;
        if (pipeline?.commands.length) pending.push({ pipeline, role, depth: scope.depth + 1, id: `${scope.id}/${i}:${j}` });
      }
    }
  }
}

function checkScopes(
  result: ValidationResult, ast: Pipeline, source: string, registry: Registry,
  context: ProjectContext | undefined, strict: boolean, configured: Record<string, number>,
) {
  const optimizations: NonNullable<ValidationResult["optimizations"]> = [];
  for (const { pipeline, role, depth, id } of scopes(ast)) {
    const local = depth === 0 ? result.lineage : lineageForScope(result.lineage!, id);
    validateSequence(pipeline, result, registry, role, local);
    validateAllSubsearches(pipeline, result, registry);
    validateCommands(pipeline, result, strict, registry);
    validateLimits(pipeline, result, registry, configured, depth);
    validateFunctions(pipeline, result, registry);
    validateSemantics(pipeline, result, registry, local);
    validateLookupSchemas(pipeline, source, context, result, registry);
    const advice = analyzeOptimizations(pipeline, source, configured, registry, local);
    for (const card of advice) {
      card.scopeId = id;
      optimizations.push(card);
    }
    checkSuggestions(pipeline, result, source, registry, local, advice);
  }
  result.optimizations = optimizations;
}

interface SourceRange {
  start: Position;
  end: Position;
  expandedStart?: Position;
  expandedEnd?: Position;
}

/** Keep AST spans expanded, public analysis ranges original, and dual coordinates for all mapped views. */
function publishCoordinates(result: ValidationResult, issueStart: number): void {
  const expansion = result.macroExpansion!;
  if (!expansion.didExpand) return;
  const positionAt = positionIndex(result.spl);
  const remap = (offset: number, isEnd: boolean) =>
    remapExpandedOffset(expansion.spanMap, result.spl, offset, isEnd, positionAt);
  const move = (item: SourceRange) => {
    if (item.expandedStart) return;
    const { start, end } = item;
    item.expandedStart = start;
    item.expandedEnd = end;
    item.start = remap(start.offset, false);
    item.end = end.offset === start.offset ? item.start : remap(end.offset, true);
  };
  result.issues.slice(issueStart).forEach(move);
  result.lineage?.stages.forEach(move);
  for (const branch of Object.values(result.lineage?.branchStages ?? {})) branch.forEach(move);
  result.lineage?.diagnostics.forEach(move);
  result.optimizations?.forEach(move);
  for (const stage of result.filterStages ?? []) {
    move(stage);
    remapFilterNodeOffsets(stage.root, remap);
  }
  if (result.outputSchema) remapOutputSchemaOffsets(result.outputSchema, remap);
}

export function validate(spl: string, options: ValidateOptions = {}): ValidationResult {
  const profile = options.registry?.profile ?? options.profile ?? options.registryOptions?.profile ?? DEFAULT_PROFILE;
  const bundle = options.context?.confLayers;
  const conf = bundle && confLayersToProjectContext(bundle, profile);
  const context = conf ? mergeProjectContexts(conf.context, options.context) : options.context;
  const configured = context?.effectiveLimits ?? {};
  const registry = resolveRegistry(options, context);
  const result = createValidationResult(spl);
  result.profile = profile;
  if (conf || context?.effectiveLimits) result.effectiveLimits = { ...conf?.resolved.effectiveLimits, ...configured };
  if (conf?.resolved.overrides.length) result.confOverrides = conf.resolved.overrides;

  const expansion = expandMacros(spl, context, {
    strictMacros: options.strictMacros,
    maxDepth: options.maxMacroDepth,
    instanceMaxDepth: configured["search.max_macro_depth"],
  });
  result.macroExpansion = expansion;
  for (const diag of expansion.diagnostics) {
    const emit = diag.severity === Severity.ERROR ? addError : addWarning;
    emit(result, diag.code, diag.message, diag.start, diag.end, diag.suggestion,
      diag.reasonId ? { reasonId: diag.reasonId, params: diag.params,
        expandedStart: diag.expandedStart, expandedEnd: diag.expandedEnd } : undefined);
  }
  validateTextBudget(result, configured);
  const issueStart = result.issues.length;
  const finish = () => {
    publishCoordinates(result, issueStart);
    if (!options.skipFixes) result.fixes = suggestFixes(spl, result, result.lineage, options);
    return finalizeDiagnostics(result);
  };

  const { splMasked, inlineComments, fatal } = prepareSource(expansion.expandedSpl, result, registry);
  result._lexSpl = splMasked;
  if (fatal) return finish();

  const tokens = new Lexer(splMasked).tokenize();
  for (const token of tokens) {
    if (token.type !== TokenType.ERROR) continue;
    if (/^["']/.test(token.value)) {
      addError(result, "SPL004", "Unclosed string literal", token.start, token.end, "Add closing quote");
    } else {
      addError(result, "SPL007", `Invalid character: ${JSON.stringify(token.value)}`, token.start, token.end, undefined,
        { reasonId: "source.invalidChar", params: { target: token.value } });
    }
  }
  if (options.liveEditing && tokens.length > 2 && tokens.at(-2)?.type === TokenType.PIPE &&
      tokens.at(-3)?.type !== TokenType.PIPE) {
    tokens.splice(tokens.length - 2, 1);
    result.incomplete = true;
  }
  const ast = parseSimple(tokens, result, registry);
  result.ast = ast;
  if (!ast) return finish();

  let schemaFields = options.schemaFields;
  if (context?.schemaFields) schemaFields = new Set([...(schemaFields ?? []), ...context.schemaFields]);
  if (context?.indexCatalog?.length) {
    const catalog = resolveCatalogFieldsForQuery(splMasked, context.indexCatalog, ast, registry);
    if (catalog.fields.size) schemaFields = new Set([...(schemaFields ?? []), ...catalog.fields]);
  }
  const withFields = schemaFields ? { ...context, schemaFields: [...schemaFields] } : context;
  const lineage = analyzeLineage(ast, splMasked, { registry, context: withFields });
  result.lineage = lineage;
  checkScopes(result, ast, splMasked, registry, withFields, options.strict ?? false, configured);
  trackFields(ast, result, {
    schemaFields, schemaMissingSeverity: options.schemaMissingSeverity === "warning" ? "warning" : "error",
    spl: splMasked, registry, context: withFields, lineage,
  });
  for (const diag of lineage.diagnostics) {
    addWarning(result, diag.code, diag.message, diag.start, diag.end, diag.suggestion, {
      reasonId: "field.dropped", scopeId: diag.scopeId, stageIndex: diag.stageIndex,
      params: { command: diag.command, field: diag.field, fields: [diag.field],
        dropStageIndex: diag.droppedByStage, droppedByCommand: diag.droppedByCommand },
    });
  }
  result.outputSchema = analyzeOutputSchema(ast, splMasked, { registry, context: withFields, lineage });
  result.filterStages = analyzeFilters(ast, splMasked, inlineComments, registry);
  return finish();
}

export { buildValidationJsonDict } from "./jsonPayload.js";
export { parseWarningGroups, groupWarnings, warningGroup } from "./warningGroups.js";
