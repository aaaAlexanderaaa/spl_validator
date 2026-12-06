// Role: Public barrel entrypoint for @spl-validator/workbench (embeddable library + SVG renderer + Web Component).
export { SplWorkbench } from "./workbench.js";
export type { SplWorkbenchOptions, WorkbenchMode, WorkbenchTab } from "./workbench.js";
export { renderSplDiagramSvg, renderLineageSvg } from "./diagramSvg.js";
export type { DiagramSvgOptions, RenderedDiagram } from "./diagramSvg.js";
export { SplWorkbenchElement, defineSplWorkbenchElement, autoMountSplWorkbenches } from "./element.js";
export { WORKBENCH_CSS } from "./styles.js";
