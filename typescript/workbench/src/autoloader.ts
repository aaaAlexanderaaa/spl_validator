// Role: Zero-config browser autoloader entrypoint (markmap-autoloader style) registering <spl-workbench> and auto-mounting [data-spl-workbench].
import { autoMountSplWorkbenches, defineSplWorkbenchElement } from "./element.js";
import { SplWorkbench } from "./workbench.js";
import { renderSplDiagramSvg, renderLineageSvg } from "./diagramSvg.js";

defineSplWorkbenchElement();

if (typeof window !== "undefined") {
  (window as unknown as Record<string, unknown>).SplWorkbench = Object.assign(SplWorkbench, {
    autoMount: autoMountSplWorkbenches,
    defineElement: defineSplWorkbenchElement,
    renderSplDiagramSvg,
    renderLineageSvg,
  });

  const boot = () => autoMountSplWorkbenches(document);
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot, { once: true });
  } else {
    boot();
  }
}
