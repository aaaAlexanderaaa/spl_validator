// Role: Zero-DOM, zero-editor pure visualization & filter-tree models for host integration (no CodeMirror or workbench chrome).
export { renderLineageSvg, renderSplDiagramSvg, buildStageDiagnosticMap } from "./diagramSvg.js";
export type { DiagramSvgOptions, RenderedDiagram, StageDiagnosticCount } from "./diagramSvg.js";
export { buildDisplayStages } from "./stageFolding.js";
export type { DisplayStage, StageFoldingOptions } from "./stageFolding.js";
export { buildTopologyGraph } from "./topologyModel.js";
export type {
  TopologyGraph,
  TopologyRow,
  TopologyBuildOptions,
  TopologyTheme,
  FieldChipData,
  FieldHealth,
  FieldMappingRow,
  EvalBranchItem,
  GateLeaf,
  GateClauseGroup,
  TributaryInfo,
  StageMacroBadge,
} from "./topologyTypes.js";
export { buildFieldLineageIndex } from "./topologyLineage.js";
export type {
  FieldLineageIndex,
  FieldTraceEvent,
  FieldTraceResult,
  FieldEventKind,
} from "./topologyLineage.js";
export { renderVerticalTopologySvg, renderVerticalTopologySvg as renderTopologySvg } from "./topologySvgExport.js";
export {
  buildDisplayFilterTree,
  buildUnifiedFilterOverview,
  evaluateFilterTree,
  formatDisplayFormula,
  isPassThroughFilter,
} from "./filterTreeLogic.js";
export type {
  DisplayFilterNode,
  UnifiedOverviewItem,
  UnifiedFilterOverview,
  TriBool,
} from "./filterTreeLogic.js";
export {
  formatJsonSchemaPreview,
  buildJsonSchemaTree,
} from "./jsonSchemaPreview.js";
export type {
  JsonSchemaFormatOptions,
  JsonSchemaTreeEntry,
  JsonSchemaTreeView,
} from "./jsonSchemaPreview.js";
