// Role: Declarative <spl-workbench> Custom Element and Markmap-style autoMountSplWorkbenches autoloader.
import { parseMacrosConf } from "@spl-validator/core";
import type { Locale } from "@spl-validator/core";
import { SplWorkbench } from "./workbench.js";
import type { WorkbenchMode, WorkbenchTab } from "./workbench.js";

const MOUNTED_KEY = "__splWorkbenchInstance";

export class SplWorkbenchElement extends HTMLElement {
  static get observedAttributes(): string[] {
    return ["mode", "strict", "title", "height", "tab", "locale"];
  }

  private instance: SplWorkbench | null = null;

  connectedCallback(): void {
    if (this.instance) return;
    const rawSpl = this.getAttribute("spl") ?? this.textContent?.trim() ?? "";
    if (!this.hasAttribute("spl")) this.textContent = "";
    const macrosAttr = this.getAttribute("macros") ?? "";
    const mode = (this.getAttribute("mode") as WorkbenchMode | null) ?? "visualizer";
    const tab = (this.getAttribute("tab") as WorkbenchTab | null) ?? "lineage";
    const locale = (this.getAttribute("locale") as Locale | null) ?? "zh-CN";
    const strict = this.hasAttribute("strict") ? this.getAttribute("strict") !== "false" : true;
    const title = this.getAttribute("title") ?? undefined;
    const height = this.getAttribute("height") ? parseInt(this.getAttribute("height")!, 10) : undefined;

    this.instance = new SplWorkbench(this, {
      spl: rawSpl,
      mode,
      initialTab: tab,
      locale,
      strict,
      ...(title ? { title } : {}),
      ...(height && !Number.isNaN(height) ? { canvasHeight: height } : {}),
      ...(macrosAttr ? { rawMacrosConf: macrosAttr, context: { macros: parseMacrosConf(macrosAttr) } } : {}),
    });
  }

  attributeChangedCallback(name: string, _oldVal: string | null, newVal: string | null): void {
    if (!this.instance) return;
    if (name === "mode" && newVal) this.instance.setMode(newVal as WorkbenchMode);
    if (name === "locale" && (newVal === "zh-CN" || newVal === "en")) this.instance.setLocale(newVal);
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

export function autoMountSplWorkbenches(root: ParentNode = document): SplWorkbench[] {
  defineSplWorkbenchElement();
  const mounted: SplWorkbench[] = [];
  const targets = root.querySelectorAll<HTMLElement>("[data-spl-workbench]");
  targets.forEach((el) => {
    if ((el as unknown as Record<string, unknown>)[MOUNTED_KEY]) return;
    const spl = el.dataset.spl ?? el.textContent?.trim() ?? "";
    const mode = (el.dataset.mode as WorkbenchMode | undefined) ?? "visualizer";
    const tab = (el.dataset.tab as WorkbenchTab | undefined) ?? "lineage";
    const locale = (el.dataset.locale as Locale | undefined) ?? "zh-CN";
    const strict = el.dataset.strict !== "false";
    const title = el.dataset.title ?? undefined;
    const height = el.dataset.height ? parseInt(el.dataset.height, 10) : undefined;
    const macrosRaw = el.dataset.macros ?? "";

    el.textContent = "";
    const instance = SplWorkbench.create(el, {
      spl,
      mode,
      initialTab: tab,
      locale,
      strict,
      ...(title ? { title } : {}),
      ...(height && !Number.isNaN(height) ? { canvasHeight: height } : {}),
      ...(macrosRaw ? { rawMacrosConf: macrosRaw, context: { macros: parseMacrosConf(macrosRaw) } } : {}),
    });
    (el as unknown as Record<string, unknown>)[MOUNTED_KEY] = instance;
    mounted.push(instance);
  });
  return mounted;
}
