// Role: Public lightweight entrypoint for @spl-validator/workbench (Markmap-style embeddable library without full Reference encyclopedia).
export { SplWorkbench, registerReferenceRenderer, registerReferenceAssets } from "./workbench.js";
export type { SplWorkbenchOptions, WorkbenchMode, WorkbenchTab, ReferenceRendererFn } from "./workbench.js";
export { SplWorkbenchElement, defineSplWorkbenchElement, autoMountSplWorkbenches } from "./element.js";
export { renderLineageSvg, renderSplDiagramSvg, buildStageDiagnosticMap } from "./diagramSvg.js";
export type { DiagramSvgOptions, RenderedDiagram, StageDiagnosticCount } from "./diagramSvg.js";
export { buildDisplayStages } from "./stageFolding.js";
export type { DisplayStage, StageFoldingOptions } from "./stageFolding.js";
export { buildTopologyGraph } from "./topologyModel.js";
export type { TopologyGraph, TopologyRow, TopologyBuildOptions } from "./topologyTypes.js";
export { renderVerticalTopologySvg } from "./topologySvgExport.js";
export { buildDisplayFilterTree, buildUnifiedFilterOverview, evaluateFilterTree, formatDisplayFormula } from "./filterTreeLogic.js";
export { formatJsonSchemaPreview, buildJsonSchemaTree } from "./jsonSchemaPreview.js";
export type { JsonSchemaFormatOptions, JsonSchemaTreeEntry, JsonSchemaTreeView } from "./jsonSchemaPreview.js";
export { WORKBENCH_CSS } from "./styles.js";
export { WORKBENCH_EXTRA_CSS } from "./stylesExtra.js";
export { WORKBENCH_TOPOLOGY_CSS } from "./stylesTopology.js";
export { WORKBENCH_REF_CSS } from "./stylesRef.js";
