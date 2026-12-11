// Role: Main SPL validation orchestrator integrating ProjectContext, macro expansion, lexing, parsing, and analyzers.
import { Lexer } from "./lexer.js";
import { TokenType } from "./tokens.js";
import { createValidationResult, addError, addWarning, Severity } from "./models/result.js";
import type { ValidationIssue, ValidationResult } from "./models/result.js";
import { posFromOffset, maskMapSearchStringPayloads, maskMarkdownTripleBackticks, extractInlineComments } from "./preprocess.js";
import { parseSimple } from "./parseSimple.js";
import { validateSequence } from "./analyzer/sequence.js";
import { validateAllSubsearches } from "./analyzer/subsearch.js";
import { checkSuggestions } from "./analyzer/suggestions.js";
import { trackFields } from "./analyzer/fields.js";
import { validateCommands } from "./validateCommands.js";
import { validateLimits } from "./validateLimits.js";
import { validateFunctions } from "./validateFunctions.js";
import { validateSemantics } from "./validateSemantics.js";
import { createRegistry, DEFAULT_REGISTRY } from "./registry.js";
import type { Registry, RegistryOptions } from "./registry.js";
import { getLookupSchema, mergeProjectContexts } from "./context.js";
import type { ProjectContext } from "./context.js";
import { confLayersToProjectContext } from "./confLayer.js";
import { resolveCatalogFieldsForQuery } from "./indexCatalog.js";
import { expandMacros, remapExpandedOffset } from "./macros/expander.js";
import { analyzeLineage } from "./analyzer/lineage.js";
import { analyzeFilters } from "./analyzer/filterTree.js";
import { remapFilterNodeOffsets } from "./analyzer/filterTreeTypes.js";
import { analyzeOptimizations } from "./analyzer/optimizer.js";
import { suggestFixes } from "./analyzer/autofix.js";
import type { Pipeline } from "./ast.js";

export interface ValidateOptions {
  strict?: boolean;
  schemaFields?: Set<string> | null;
  schemaMissingSeverity?: "error" | "warning";
  registry?: Registry;
  registryOptions?: RegistryOptions;
  context?: ProjectContext;
  strictMacros?: boolean;
  maxMacroDepth?: number;
}

function resolveRegistry(options?: ValidateOptions, effectiveContext?: ProjectContext): Registry {
  if (options?.registry) return options.registry;
  const ctx = effectiveContext ?? options?.context;
  const regOpts: RegistryOptions | undefined =
    options?.registryOptions ??
    (ctx && (ctx.enabledPacks !== undefined || ctx.customPacks?.length)
      ? {
          ...(ctx.enabledPacks !== undefined ? { enabledPacks: ctx.enabledPacks } : {}),
          ...(ctx.customPacks ? { customPacks: ctx.customPacks } : {}),
        }
      : undefined);
  return regOpts ? createRegistry(regOpts) : DEFAULT_REGISTRY;
}

function validateLookupSchemas(
  pipeline: Pipeline,
  workingSpl: string,
  context: ProjectContext | undefined,
  result: ValidationResult,
): void {
  if (!context?.lookups || !Object.keys(context.lookups).length) return;
  for (const cmd of pipeline.commands) {
    const cname = cmd.name.toLowerCase();
    if (cname !== "lookup") continue;

    const slice = workingSpl.slice(cmd.start.offset, Math.max(cmd.start.offset, cmd.end.offset + 1));
    const toks = new Lexer(slice)
      .tokenize()
      .filter((t) => t.type !== TokenType.EOF && t.type !== TokenType.COMMA);
    // Drop leading 'lookup' and any key=value options (like local=true, update=true)
    const positional: Array<{ type: TokenType; value: string }> = [];
    for (let i = 1; i < toks.length; i++) {
      const t = toks[i]!;
      if (t.type === TokenType.IDENTIFIER && toks[i + 1]?.type === TokenType.EQ) {
        i += 2;
        continue;
      }
      positional.push({ type: t.type, value: t.value });
    }

    const tableName = positional[0]?.value;
    if (!tableName) continue;
    const schema = getLookupSchema(context, tableName);
    if (!schema || !schema.fields.length) continue;

    const knownCols = new Set(schema.fields.map((f) => f.toLowerCase()));
    let skipNextAlias = false;
    for (let i = 1; i < positional.length; i++) {
      const tok = positional[i]!;
      const upper = tok.value.toUpperCase();
      if (tok.type === TokenType.OUTPUT || tok.type === TokenType.OUTPUTNEW || upper === "OUTPUT" || upper === "OUTPUTNEW") {
        skipNextAlias = false;
        continue;
      }
      if (tok.type === TokenType.AS || upper === "AS") {
        skipNextAlias = true;
        continue;
      }
      if (skipNextAlias) {
        skipNextAlias = false;
        continue;
      }
      if (tok.type !== TokenType.IDENTIFIER && tok.type !== TokenType.STRING) continue;
      if (!knownCols.has(tok.value.toLowerCase())) {
        addWarning(
          result,
          "LKP001",
          `Lookup '${schema.name}' does not define column '${tok.value}' (available: ${schema.fields.join(", ")})`,
          cmd.start,
          cmd.end,
          `Check the header row of '${schema.name}' or fix the column name.`,
        );
      }
    }
  }
}

export function validate(spl: string, options?: ValidateOptions): ValidationResult {
  const strict = options?.strict ?? false;
  const confBundle = options?.context?.confLayers;
  const confResolved = confBundle ? confLayersToProjectContext(confBundle) : undefined;
  const effectiveContext = confResolved
    ? mergeProjectContexts(confResolved.context, options?.context)
    : options?.context;
  const effectiveLimits =
    confResolved?.resolved.effectiveLimits || effectiveContext?.effectiveLimits
      ? { ...(confResolved?.resolved.effectiveLimits ?? {}), ...(effectiveContext?.effectiveLimits ?? {}) }
      : undefined;

  const registry = resolveRegistry(options, effectiveContext);
  const result = createValidationResult(spl);
  if (effectiveLimits) result.effectiveLimits = effectiveLimits;
  if (confResolved?.resolved.overrides.length) result.confOverrides = confResolved.resolved.overrides;

  // Step 1: Macro expansion (preserves original span map; safe fallback when no macros supplied)
  const expansion = expandMacros(spl, effectiveContext, {
    strictMacros: options?.strictMacros,
    maxDepth: options?.maxMacroDepth,
  });
  result.macroExpansion = expansion;

  for (const diag of expansion.diagnostics) {
    if (diag.severity === Severity.ERROR) {
      addError(result, diag.code, diag.message, diag.start, diag.end, diag.suggestion);
    } else {
      addWarning(result, diag.code, diag.message, diag.start, diag.end, diag.suggestion);
    }
  }

  const issueCountBeforeExpanded = result.issues.length;
  const workingSpl = expansion.expandedSpl;

  const [splForLexing, fencedSpans, unclosedFence] = maskMarkdownTripleBackticks(workingSpl);
  const inlineComments = extractInlineComments(workingSpl, fencedSpans);
  if (fencedSpans.length) {
    const [startOff, endOff] = fencedSpans[0]!;
    addWarning(
      result,
      "SPL052",
      "Ignoring markdown fence ```...``` blocks (not SPL syntax)",
      posFromOffset(workingSpl, startOff),
      posFromOffset(workingSpl, endOff),
      "Remove ```...``` from the SPL before running in Splunk.",
    );
  }
  if (unclosedFence) {
    const startOff = workingSpl.indexOf("```");
    const start = posFromOffset(workingSpl, startOff >= 0 ? startOff : 0);
    addError(
      result,
      "SPL011",
      "Unclosed markdown fence ``` (expected closing ```)",
      start,
      start,
      "Add the closing ``` or remove the fence markers.",
    );
    remapNewIssues(result, issueCountBeforeExpanded, expansion);
    result.fixes = suggestFixes(spl, result);
    return result;
  }

  const [splMasked, mapPayloadSpans] = maskMapSearchStringPayloads(splForLexing);
  if (mapPayloadSpans.length) {
    const p0 = mapPayloadSpans[0]![0];
    const p1 = mapPayloadSpans[mapPayloadSpans.length - 1]![1] - 1;
    addWarning(
      result,
      "SPL054",
      'Ignoring inner SPL in map search="..." strings (opaque for validation; Splunk still runs each mapped search)',
      posFromOffset(workingSpl, p0),
      posFromOffset(workingSpl, Math.max(p0, p1)),
      "Expand or remove map search strings if you need them validated as SPL.",
    );
  }

  result._lexSpl = splMasked;

  const lexer = new Lexer(splMasked);
  const tokens = lexer.tokenize();

  for (const token of tokens) {
    if (token.type === TokenType.ERROR) {
      if (token.value.startsWith('"') || token.value.startsWith("'")) {
        addError(result, "SPL004", "Unclosed string literal", token.start, token.end, "Add closing quote");
      } else {
        addError(result, "SPL007", `Invalid character: ${JSON.stringify(token.value)}`, token.start, token.end);
      }
    }
  }

  const ast = parseSimple(tokens, result, registry);
  result.ast = ast;

  if (!ast) {
    remapNewIssues(result, issueCountBeforeExpanded, expansion);
    result.fixes = suggestFixes(spl, result);
    return result;
  }

  validateSequence(ast, result, registry);
  validateAllSubsearches(ast, result, registry);
  validateCommands(ast, result, strict, registry);
  validateLimits(ast, result, registry, effectiveLimits);
  validateFunctions(ast, result, registry);
  validateSemantics(ast, result, registry);
  validateLookupSchemas(ast, splMasked, effectiveContext, result);
  checkSuggestions(ast, result);

  let schemaFields: Set<string> | null | undefined = options?.schemaFields;
  if (effectiveContext?.schemaFields?.length) {
    schemaFields = new Set([...(schemaFields ?? []), ...effectiveContext.schemaFields]);
  }
  if (effectiveContext?.indexCatalog?.length) {
    const resolvedCat = resolveCatalogFieldsForQuery(splMasked, effectiveContext.indexCatalog);
    if (resolvedCat.fields.size) {
      schemaFields = new Set([...(schemaFields ?? []), ...resolvedCat.fields]);
    }
  }
  let missingSev = options?.schemaMissingSeverity ?? "error";
  if (missingSev !== "error" && missingSev !== "warning") missingSev = "error";
  trackFields(ast, result, {
    schemaFields,
    schemaMissingSeverity: missingSev,
    spl: splMasked,
  });

  const lineageContext =
    schemaFields && schemaFields.size
      ? { ...(effectiveContext ?? {}), schemaFields: [...schemaFields] }
      : effectiveContext;
  const lineage = analyzeLineage(ast, splMasked, { registry, context: lineageContext });
  result.lineage = lineage;
  for (const diag of lineage.diagnostics) {
    // Avoid duplicating an identical FLD001 error already reported at the exact same command
    addWarning(result, diag.code, diag.message, diag.start, diag.end, diag.suggestion);
  }

  const filterStages = analyzeFilters(ast, splMasked, inlineComments);
  if (expansion.didExpand) {
    const remap = (offset: number, isEnd: boolean) =>
      remapExpandedOffset(expansion.spanMap, expansion.originalSpl, offset, isEnd);
    for (const fs of filterStages) {
      fs.start = remap(fs.start.offset, false);
      fs.end = remap(fs.end.offset, true);
      remapFilterNodeOffsets(fs.root, remap);
    }
  }
  result.filterStages = filterStages;
  const optimizations = analyzeOptimizations(ast, splMasked, effectiveLimits);
  if (expansion.didExpand) {
    for (const opt of optimizations) {
      opt.start = remapExpandedOffset(expansion.spanMap, expansion.originalSpl, opt.start.offset, false);
      opt.end = remapExpandedOffset(expansion.spanMap, expansion.originalSpl, opt.end.offset, true);
    }
  }
  result.optimizations = optimizations;

  remapNewIssues(result, issueCountBeforeExpanded, expansion);
  result.fixes = suggestFixes(spl, result, lineage);
  return result;
}

function remapNewIssues(
  result: ValidationResult,
  startIdx: number,
  expansion: NonNullable<ValidationResult["macroExpansion"]>,
): void {
  if (!expansion.didExpand) return;
  for (let i = startIdx; i < result.issues.length; i++) {
    const issue: ValidationIssue = result.issues[i]!;
    issue.expandedStart = issue.start;
    issue.expandedEnd = issue.end;
    issue.start = remapExpandedOffset(expansion.spanMap, expansion.originalSpl, issue.start.offset, false);
    issue.end = remapExpandedOffset(expansion.spanMap, expansion.originalSpl, issue.end.offset, true);
  }
}

export { buildValidationJsonDict } from "./jsonPayload.js";
export { parseWarningGroups, groupWarnings, warningGroup } from "./warningGroups.js";
