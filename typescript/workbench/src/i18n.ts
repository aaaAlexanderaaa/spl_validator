// Role: Bilingual (zh-CN default + EN) UI string dictionary for @spl-validator/workbench.
import type { Locale } from "@spl-validator/core";

export interface UiStrings {
  defaultTitle: string;
  tabs: {
    lineage: string;
    filters: string;
    diagnostics: string;
    macros: string;
    context: string;
    conf: string;
    reference: string;
  };
  strict: string;
  compactView: string;
  foldStages: string;
  splLabel: string;
  splPlaceholder: string;
  statusValid: string;
  statusValidWarn: (w: number) => string;
  statusInvalid: (e: number, w: number) => string;
  stageMeta: (stages: number, fields: number, macros: number, overrides: number) => string;
  legend: { gen: string; str: string; xfm: string; orc: string };
  fit: string;
  exportSvg: string;
  langToggle: string;
  jumpLineHint: (line: number, col: number) => string;
}

const ZH: UiStrings = {
  defaultTitle: "SPL 静态分析与可视化工作台",
  tabs: {
    lineage: "流程与血缘",
    filters: "过滤树",
    diagnostics: "诊断与优化",
    macros: "宏展开",
    context: "环境与字段",
    conf: "配置覆盖",
    reference: "手册与案例",
  },
  strict: "严格校验",
  compactView: "紧凑逻辑视图",
  foldStages: "合并连续阶段",
  splLabel: "SPL 查询语句",
  splPlaceholder: "输入 SPL 查询，或点击顶部『手册与案例』一键载入安全检测实战示例…",
  statusValid: "语法通过",
  statusValidWarn: (w) => `语法通过 · ${w} 项提醒`,
  statusInvalid: (e, w) => `${e} 项错误 · ${w} 项提醒`,
  stageMeta: (stages, fields, macros, overrides) =>
    `${stages} 个阶段 · ${fields} 个输出字段` +
    (macros ? ` · 已展开 ${macros} 个宏` : "") +
    (overrides ? ` · ${overrides} 项本地配置覆盖` : ""),
  legend: {
    gen: "生成",
    str: "流式",
    xfm: "转换（重塑字段）",
    orc: "编排",
  },
  fit: "自适应",
  exportSvg: "导出 SVG",
  langToggle: "EN",
  jumpLineHint: (line, col) => `已定位到第 ${line} 行第 ${col} 列`,
};

const EN: UiStrings = {
  defaultTitle: "SPL Workbench",
  tabs: {
    lineage: "Pipeline & Lineage",
    filters: "Filter Tree",
    diagnostics: "Diagnostics & Perf",
    macros: "Macros",
    context: "Environment & Fields",
    conf: "Conf Overrides",
    reference: "Reference & Demos",
  },
  strict: "Strict",
  compactView: "Compact Logical",
  foldStages: "Fold Adjacent",
  splLabel: "SPL Query",
  splPlaceholder: "Enter SPL query or open Reference & Demos to load a real-world example…",
  statusValid: "Valid",
  statusValidWarn: (w) => `Valid · ${w} notice${w === 1 ? "" : "s"}`,
  statusInvalid: (e, w) => `${e} error${e === 1 ? "" : "s"} · ${w} notice${w === 1 ? "" : "s"}`,
  stageMeta: (stages, fields, macros, overrides) =>
    `${stages} stage${stages === 1 ? "" : "s"} · ${fields} output field${fields === 1 ? "" : "s"}` +
    (macros ? ` · ${macros} macro${macros === 1 ? "" : "s"}` : "") +
    (overrides ? ` · ${overrides} conf override${overrides === 1 ? "" : "s"}` : ""),
  legend: {
    gen: "Generating",
    str: "Streaming",
    xfm: "Transforming (drops)",
    orc: "Orchestrating",
  },
  fit: "Fit",
  exportSvg: "Export SVG",
  langToggle: "中文",
  jumpLineHint: (line, col) => `Highlighted Ln ${line}, Col ${col}`,
};

export function getStrings(locale: Locale): UiStrings {
  return locale === "en" ? EN : ZH;
}
