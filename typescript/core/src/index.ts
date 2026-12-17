// Role: Public barrel entrypoint for @spl-validator/core (zero Node/DOM dependencies).
export { validate, buildValidationJsonDict, parseWarningGroups, groupWarnings, warningGroup } from "./validate.js";
export type { ValidateOptions } from "./validate.js";
export type { ValidationJsonOptions } from "./jsonPayload.js";
export type { ValidationResult, ValidationIssue, DiagnosticParams, DiagnosticDetails, DiagnosticIdentity } from "./models/result.js";
export { createValidationResult, addError, addWarning, Severity } from "./models/result.js";
export { OUTPUT_JSON_SCHEMA_VERSION, PACKAGE_VERSION } from "./contract.js";
export type { Pipeline, Command, Argument, Clause, Subsearch, SubsearchRole, Expression } from "./ast.js";
export {
  formatExpr,
  collectExprFields,
  extractJoinKeys,
  parseLookupClause,
  parseRenamePairs,
  parseTojsonClause,
  parseTstatsClause,
} from "./analyzer/lineageExtractors.js";
export { Lexer } from "./lexer.js";
export { TokenType, pos } from "./tokens.js";
export type { Token, Position } from "./tokens.js";
export { ExpressionParser } from "./parser/expressionParser.js";
export { CommandParser } from "./parser/commandParser.js";
export {
  DEFAULT_REGISTRY,
  DEFAULT_PROFILE,
  createRegistry,
  getCommand,
  isGeneratingCommand,
  isKnownCommand,
  getFunction,
  isKnownFunction,
  validateFunctionArity,
  validateFunctionContext,
  evalExpressionCommands,
  statsAggregationCommands,
  generatingCommandsSet,
  listBuiltInPacks,
} from "./registry.js";
export type {
  Registry,
  RegistryOptions,
  ClassicProfile,
  RegistryPackDef,
  CommandDefJson,
  FunctionDefJson,
} from "./registry.js";
export type { ResolvedLimit } from "./analyzer/limitsSemantic.js";
export { OFFICIAL_LIMITS, LIMITS, COMMAND_SEMANTICS, getLimit, getSemanticWarning, resolveLimit, profileLimits, LIMIT_CONFLICTS } from "./analyzer/limitsSemantic.js";
export {
  parseMacrosConf,
  parseCsvHeader,
  mergeProjectContexts,
  macroLookupKey,
  normalizeLookupKey,
  getLookupSchema,
} from "./context.js";
export type { MacroDefinition, LookupSchema, ProjectContext } from "./context.js";
export { expandMacros, remapExpandedOffset, remapIssueToOriginal } from "./macros/expander.js";
export type {
  SourceSpanMapping,
  MacroExpansionRecord,
  MacroExpansionOptions,
  MacroExpansionResult,
} from "./macros/expander.js";
export { analyzeLineage } from "./analyzer/lineage.js";
export type {
  StageCategory,
  DataShape,
  FieldAction,
  FieldPresence,
  FieldNode,
  LineageEdge,
  StageLineage,
  FieldOriginStep,
  FieldOriginTrace,
  LineageDiagnostic,
  FieldLineageGraph,
} from "./analyzer/lineageTypes.js";
export { suggestFixes, applyFixes, buildUnifiedDiff } from "./analyzer/autofix.js";
export type { AutoFixEdit, DiffLine, AutoFixOutcome } from "./analyzer/autofix.js";
export {
  parseSplunkConf,
  formatSplunkConf,
  mergeConfLayers,
  getDefaultLimitsConfText,
  getDefaultPropsConfText,
  getDefaultCommandsConfText,
  extractPropsDeclaredFields,
  extractCommandsPack,
  resolveConfLayers,
  confLayersToProjectContext,
} from "./confLayer.js";
export type {
  ConfStanzas,
  ConfOverrideEntry,
  ConfLayerInput,
  ConfLayerBundle,
  ResolvedConfLayers,
} from "./confLayer.js";
export {
  buildDiscoveryQueries,
  parseIndexFieldsPaste,
  parseMacrosImport,
  parseLimitsImport,
  resolveCatalogFieldsForQuery,
} from "./indexCatalog.js";
export type {
  FieldProvenance,
  IndexFieldEntry,
  IndexSchemaRecord,
  DiscoveryQueryTemplate,
} from "./indexCatalog.js";
export { analyzeFilters } from "./analyzer/filterTree.js";
export type {
  FilterNodeKind,
  FilterNode,
  FilterStageMode,
  FilterStageSummary,
} from "./analyzer/filterTree.js";
export { analyzeOptimizations } from "./analyzer/optimizer.js";
export type {
  OptimizationCategory,
  OptimizationImpact,
  OptimizationAdvice,
} from "./analyzer/optimizer.js";
export { presentDiagnostic, groupDiagnosticsByRootCause } from "./diagnosticsCatalog.js";
export type {
  Locale,
  DiagnosticCategory,
  PresentedDiagnostic,
  DiagnosticGroup,
} from "./diagnosticsCatalog.js";
export {
  analyzeOutputSchema,
  collectStageJsonSchemas,
  flattenJsonSchemaNode,
  remapOutputSchemaOffsets,
  isJsonSchemaValue,
  collectNodeRefs,
  DEFAULT_MAX_SCHEMA_DEPTH,
  DEFAULT_MAX_SCHEMA_NODES,
} from "./analyzer/outputSchema.js";
export type {
  JsonSchemaNode,
  JsonPathSegment,
  JsonAssignmentSnapshot,
  JsonObjectProperty,
  FlattenedOutputKey,
  OutputFieldSchema,
  OutputSchemaSummary,
  OutputSchemaOptions,
} from "./analyzer/outputSchemaTypes.js";
