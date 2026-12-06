// Role: Declarative <spl-workbench> Custom Element and Markmap-style autoMountSplWorkbenches autoloader.
import { parseMacrosConf } from "@spl-validator/core";
import { SplWorkbench } from "./workbench.js";
import type { WorkbenchMode, WorkbenchTab } from "./workbench.js";

const MOUNTED_KEY = "__splWorkbenchInstance";

export class SplWorkbenchElement extends HTMLElement {
  static get observedAttributes(): string[] {
    return ["mode", "strict", "title", "height", "tab"];
  }

  private instance: SplWorkbench | null = null;

  connectedCallback(): void {
    if (this.instance) return;
    const rawSpl = this.getAttribute("spl") ?? this.textContent?.trim() ?? "";
    const macrosAttr = this.getAttribute("macros") ?? "";
    const mode = (this.getAttribute("mode") as WorkbenchMode | null) ?? "visualizer";
    const tab = (this.getAttribute("tab") as WorkbenchTab | null) ?? "lineage";
    const strict = this.hasAttribute("strict") ? this.getAttribute("strict") !== "false" : true;
    const title = this.getAttribute("title") ?? (mode === "visualizer" ? "SPL Pipeline & Lineage" : "SPL Workbench");
    const height = this.getAttribute("height") ? parseInt(this.getAttribute("height")!, 10) : undefined;

    this.instance = new SplWorkbench(this, {
      spl: rawSpl,
      mode,
      initialTab: tab,
      strict,
      title,
      ...(height && !Number.isNaN(height) ? { canvasHeight: height } : {}),
      ...(macrosAttr ? { rawMacrosConf: macrosAttr, context: { macros: parseMacrosConf(macrosAttr) } } : {}),
    });
  }

  attributeChangedCallback(name: string, _oldVal: string | null, newVal: string | null): void {
    if (!this.instance) return;
    if (name === "mode" && newVal) this.instance.setMode(newVal as WorkbenchMode);
  }

  disconnectedCallback(): void {
    this.instance?.destroy();
    this.instance = null;
  }

  get workbench(): SplWorkbench | null {
    return this.instance;
  }
}

export function defineSplWorkbenchElement(tagName = "spl-workbench"): void {
  if (typeof customElements !== "undefined" && !customElements.get(tagName)) {
    customElements.define(tagName, SplWorkbenchElement);
  }
}

/**
 * Markmap-style declarative autoloader: upgrades every `[data-spl-workbench]` or `.spl-workbench[data-spl]`
 * container inside `root` into a Shadow-DOM-isolated interactive SPL workbench or visualizer.
 */
export function autoMountSplWorkbenches(root: ParentNode = document): SplWorkbench[] {
  defineSplWorkbenchElement();
  const mounted: SplWorkbench[] = [];
  const targets = root.querySelectorAll<HTMLElement>("[data-spl-workbench]");
  targets.forEach((el) => {
    if ((el as unknown as Record<string, unknown>)[MOUNTED_KEY]) return;
    const spl = el.dataset.spl ?? el.textContent?.trim() ?? "";
    const mode = (el.dataset.mode as WorkbenchMode | undefined) ?? "visualizer";
    const tab = (el.dataset.tab as WorkbenchTab | undefined) ?? "lineage";
    const strict = el.dataset.strict !== "false";
    const title = el.dataset.title ?? (mode === "visualizer" ? "SPL Pipeline & Lineage" : "SPL Workbench");
    const height = el.dataset.height ? parseInt(el.dataset.height, 10) : undefined;
    const macrosRaw = el.dataset.macros ?? "";

    // Clear raw text content cleanly before Shadow DOM takes over
    el.textContent = "";
    const instance = SplWorkbench.create(el, {
      spl,
      mode,
      initialTab: tab,
      strict,
      title,
      ...(height && !Number.isNaN(height) ? { canvasHeight: height } : {}),
      ...(macrosRaw ? { rawMacrosConf: macrosRaw, context: { macros: parseMacrosConf(macrosRaw) } } : {}),
    });
    (el as unknown as Record<string, unknown>)[MOUNTED_KEY] = instance;
    mounted.push(instance);
  });
  return mounted;
}
