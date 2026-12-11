// Role: Deterministic, zero-DOM SVG generator for SPL pipelines with smart stage folding, diagnostic badges, and filter markers.
import { validate } from "@spl-validator/core";
import type {
  FieldLineageGraph,
  FieldNode,
  FilterNode,
  FilterStageSummary,
  LineageEdge,
  Locale,
  StageLineage,
  ValidateOptions,
  ValidationResult,
} from "@spl-validator/core";
import { buildDisplayStages } from "./stageFolding.js";
import type { StageFoldingOptions } from "./stageFolding.js";

export interface StageDiagnosticCount {
  errors: number;
  warnings: number;
}

export interface DiagramSvgOptions extends StageFoldingOptions {
  /** Maximum field pills displayed inside a single stage column before collapsing extras. */
  maxFieldsPerStage?: number;
  /** Show dropped fields explicitly at transforming boundaries. */
  showDropped?: boolean;
  /** UI language for SVG stage badges (`zh-CN` default). */
  locale?: Locale;
  /** Per-stage diagnostic counts (errors & warnings) rendered as header corner pills. */
  stageDiagnostics?: ReadonlyMap<number, StageDiagnosticCount>;
  /** Filter stage condition counts (`stageIndex -> conditionCount`) rendered as clickable filter badges. */
  filterStages?: readonly FilterStageSummary[];
  /** Currently highlighted stage index (from clicking a diagnostic or filter stage). */
  highlightedStageIndex?: number | null;
}

export interface RenderedDiagram {
  svg: string;
  width: number;
  height: number;
  lineage: FieldLineageGraph | null;
}

const STAGE_STYLE: Record<
  StageLineage["category"],
  { fill: string; stroke: string; badge: string; labelEn: string; labelZh: string }
> = {
  generating: { fill: "#eef2ff", stroke: "#6366f1", badge: "#3e63dd", labelEn: "GEN", labelZh: "生成" },
  streaming: { fill: "#f0fdfa", stroke: "#14b8a6", badge: "#0f766e", labelEn: "STR", labelZh: "流式" },
  transforming: { fill: "#fffbeb", stroke: "#f59e0b", badge: "#b45309", labelEn: "XFM", labelZh: "转换" },
  orchestrating: { fill: "#f5f3ff", stroke: "#8b5cf6", badge: "#6d28d9", labelEn: "ORC", labelZh: "编排" },
};

const ACTION_COLOR: Record<FieldNode["action"], { bg: string; stroke: string; text: string; tagEn: string; tagZh: string }> = {
  source: { bg: "#f8fafc", stroke: "#cbd5e1", text: "#334155", tagEn: "src", tagZh: "源" },
  created: { bg: "#ecfdf5", stroke: "#34d399", text: "#065f46", tagEn: "new", tagZh: "新建" },
  modified: { bg: "#eff6ff", stroke: "#60a5fa", text: "#1e40af", tagEn: "mod", tagZh: "修改" },
  renamed: { bg: "#f5f3ff", stroke: "#a78bfa", text: "#5b21b6", tagEn: "as", tagZh: "改名" },
  extracted: { bg: "#ecfeff", stroke: "#22d3ee", text: "#155e75", tagEn: "ext", tagZh: "提取" },
  enriched: { bg: "#eff6ff", stroke: "#0071e3", text: "#005bb5", tagEn: "lkp", tagZh: "维表" },
  aggregated: { bg: "#fffbeb", stroke: "#fbbf24", text: "#92400e", tagEn: "agg", tagZh: "聚合" },
  grouped: { bg: "#eef2ff", stroke: "#818cf8", text: "#3730a3", tagEn: "by", tagZh: "分组" },
  passthrough: { bg: "#ffffff", stroke: "#cbd5e1", text: "#475569", tagEn: "pass", tagZh: "透传" },
  dropped: { bg: "#fef2f2", stroke: "#fca5a5", text: "#991b1b", tagEn: "drop", tagZh: "丢弃" },
  missing: { bg: "#fef2f2", stroke: "#ef4444", text: "#991b1b", tagEn: "miss", tagZh: "缺失" },
};

const EDGE_COLOR: Record<LineageEdge["kind"], string> = {
  passthrough: "#94a3b8",
  eval: "#0071e3",
  rename: "#7c3aed",
  extract: "#0891b2",
  lookup: "#2563eb",
  aggregate: "#d97706",
  group_by: "#4f46e5",
  drop: "#ef4444",
};

function escXml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function truncate(s: string, max: number): string {
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

interface FilterPreviewChip {
  text: string;
  tag: string;
  tip: string;
}

function collectFilterPreviewChips(info: FilterStageSummary, locale: Locale): FilterPreviewChip[] {
  const isZh = locale === "zh-CN";
  const chips: FilterPreviewChip[] = [];
  const rootTag =
    info.root.kind === "and"
      ? "AND"
      : info.root.kind === "or"
        ? "OR"
        : info.root.kind === "not"
          ? "NOT"
          : isZh
            ? "过滤"
            : "FLT";

  const visit = (node: FilterNode, parentTag: string) => {
    if (chips.length >= 3) return;
    if (!node.children?.length) {
      const label = isZh ? node.labelZh : node.labelEn;
      const drop = isZh ? node.excludedZh : node.excludedEn;
      chips.push({
        text: label,
        tag: parentTag,
        tip: `${isZh ? "保留" : "Keep"}: ${label} | ${isZh ? "过滤掉" : "Drop"}: ${drop}`,
      });
      return;
    }
    const nextTag = node.kind === "and" ? "AND" : node.kind === "or" ? "OR" : node.kind === "not" ? "NOT" : parentTag;
    for (const ch of node.children) visit(ch, nextTag);
  };

  visit(info.root, rootTag);
  if (info.conditionCount > chips.length) {
    chips.push({
      text: isZh ? `还有 ${info.conditionCount - chips.length} 项条件 · 查看过滤树` : `+${info.conditionCount - chips.length} more · inspect tree`,
      tag: "→",
      tip: isZh ? "点击展开完整布尔过滤树" : "Click to inspect full boolean filter tree",
    });
  }
  return chips;
}

export function buildStageDiagnosticMap(result: ValidationResult): Map<number, StageDiagnosticCount> {
  const map = new Map<number, StageDiagnosticCount>();
  const cmds = result.ast?.commands;
  if (!cmds?.length) return map;

  for (const iss of result.issues) {
    const off = iss.expandedStart?.offset ?? iss.start.offset;
    let idx = cmds.findIndex((c) => off >= c.start.offset && off <= Math.max(c.end.offset, c.start.offset + 1));
    if (idx === -1) {
      const line = iss.expandedStart?.line ?? iss.start.line;
      idx = cmds.findIndex((c) => line >= c.start.line && line <= c.end.line);
    }
    if (idx < 0) continue;
    const cur = map.get(idx) ?? { errors: 0, warnings: 0 };
    if (iss.severity === "error") cur.errors += 1;
    else cur.warnings += 1;
    map.set(idx, cur);
  }
  return map;
}

export function renderLineageSvg(lineage: FieldLineageGraph, options?: DiagramSvgOptions): RenderedDiagram {
  const maxFields = options?.maxFieldsPerStage ?? 12;
  const locale: Locale = options?.locale ?? "zh-CN";
  const isZh = locale === "zh-CN";
  const { stages, nodeRemap } = buildDisplayStages(lineage, options);

  if (!stages.length) {
    const emptyText = isZh ? "输入 SPL 查询即可生成管道流程与字段血缘图" : "Enter an SPL query to render pipeline & field lineage";
    return {
      svg: `<svg xmlns="http://www.w3.org/2000/svg" width="440" height="120" viewBox="0 0 440 120" role="img" aria-label="${escXml(emptyText)}"><text x="220" y="64" text-anchor="middle" fill="#64748b" font-family="-apple-system,sans-serif" font-size="13">${escXml(emptyText)}</text></svg>`,
      width: 440,
      height: 120,
      lineage,
    };
  }

  const filterMap = new Map<number, FilterStageSummary>();
  for (const f of options?.filterStages ?? []) filterMap.set(f.stageIndex, f);

  const PAD_X = 28;
  const PAD_Y = 24;
  const COL_W = 224;
  const COL_GAP = 62;
  const HEADER_H = 74;
  const ROW_H = 28;
  const ROW_GAP = 7;

  const stageFilterChips = stages.map((s) => {
    const fInfo = s.memberStages.length === 1 ? filterMap.get(s.primaryStageIndex) : undefined;
    return s.nodes.length === 0 && fInfo ? collectFilterPreviewChips(fInfo, locale) : [];
  });

  const maxRows = Math.max(
    2,
    ...stages.map((s, idx) => Math.max(Math.min(maxFields, s.nodes.length), stageFilterChips[idx]!.length)),
  );
  const colBodyH = HEADER_H + 14 + maxRows * (ROW_H + ROW_GAP) + 14;
  const width = PAD_X * 2 + stages.length * COL_W + Math.max(0, stages.length - 1) * COL_GAP;
  const height = PAD_Y * 2 + colBodyH;

  const anchors = new Map<string, { x: number; y: number; w: number; h: number }>();
  const stageParts: string[] = [];
  const nodeParts: string[] = [];
  const edgeParts: string[] = [];

  for (let idx = 0; idx < stages.length; idx++) {
    const s = stages[idx]!;
    const x = PAD_X + idx * (COL_W + COL_GAP);
    const y = PAD_Y;
    const st = STAGE_STYLE[s.category];
    const items = s.nodes.slice(0, maxFields);
    const previewChips = stageFilterChips[idx]!;
    const rowCount = Math.max(items.length, previewChips.length);
    const colH = Math.max(HEADER_H + 44, HEADER_H + 14 + rowCount * (ROW_H + ROW_GAP) + 14);

    // Aggregate diagnostics across all member stages in this display card
    let errCount = 0;
    let warnCount = 0;
    for (const mIdx of s.memberStages) {
      const c = options?.stageDiagnostics?.get(mIdx);
      if (c) {
        errCount += c.errors;
        warnCount += c.warnings;
      }
    }
    const isHighlighted =
      options?.highlightedStageIndex !== null &&
      options?.highlightedStageIndex !== undefined &&
      s.memberStages.includes(options.highlightedStageIndex);
    const filterInfo = s.memberStages.length === 1 ? filterMap.get(s.primaryStageIndex) : undefined;

    if (idx > 0) {
      const prevX = PAD_X + (idx - 1) * (COL_W + COL_GAP) + COL_W;
      const arrowY = y + 36;
      edgeParts.push(
        `<path d="M ${prevX} ${arrowY} L ${x - 6} ${arrowY}" stroke="#cbd5e1" stroke-width="1.6" fill="none" marker-end="url(#spl-arrow-muted)" />`,
      );
    }

    const strokeColor = isHighlighted
      ? "#0071e3"
      : errCount > 0
        ? "#dc2626"
        : warnCount > 0
          ? "#d97706"
          : s.dropsUnmentioned
            ? "#f59e0b"
            : "#dce3ec";
    const strokeWidth = isHighlighted ? "2.6" : errCount > 0 || warnCount > 0 || s.dropsUnmentioned ? "1.6" : "1";

    const stageMetaText = s.isFolded
      ? isZh
        ? s.isCompactCrossFilter
          ? `已跨独立过滤合并 · 点击展开`
          : `合并 ${s.memberStages.length} 段 · 点击展开`
        : s.isCompactCrossFilter
          ? `Compact merged · click to expand`
          : `Folded ${s.memberStages.length} stages · expand`
      : s.dropsUnmentioned
        ? isZh
          ? `丢弃 ${s.droppedCount} 个未列出字段`
          : `drops ${s.droppedCount} unmentioned field${s.droppedCount === 1 ? "" : "s"}`
        : isZh
          ? `第 ${s.primaryStageIndex + 1} 步 · ${s.activeCount} 个活跃字段`
          : `stage ${s.primaryStageIndex + 1} · ${s.activeCount} active`;

    const hasDiag = errCount > 0 || warnCount > 0;
    const diagPillSvg = hasDiag
      ? `<g class="spl-stage-diag" tabindex="0" role="button" data-stage="${s.primaryStageIndex}" style="cursor:pointer">` +
        `<rect x="${x + COL_W - 52}" y="${y + 9}" width="42" height="18" rx="9" fill="${errCount > 0 ? "#dc2626" : "#d97706"}" />` +
        `<text x="${x + COL_W - 31}" y="${y + 21.5}" text-anchor="middle" fill="#ffffff" font-size="9.5" font-weight="700" font-family="-apple-system,sans-serif">${errCount > 0 ? `${isZh ? "错" : "E"} ${errCount}` : `${isZh ? "警" : "W"} ${warnCount}`}</text>` +
        `</g>`
      : "";
    const filterPillSvg = filterInfo
      ? (() => {
          const fw = 52;
          const fx = hasDiag ? x + COL_W - 108 : x + COL_W - 62;
          return (
            `<g class="spl-stage-filter" tabindex="0" role="button" data-filter-stage="${filterInfo.stageIndex}" style="cursor:pointer">` +
            `<title>${escXml(isZh ? `点击查看第 ${filterInfo.stageIndex + 1} 步布尔过滤树（保留 vs 过滤掉）` : `Inspect Stage ${filterInfo.stageIndex + 1} boolean filter tree`)}</title>` +
            `<rect x="${fx}" y="${y + 9}" width="${fw}" height="18" rx="9" fill="#0071e3" />` +
            `<text x="${fx + fw / 2}" y="${y + 21.5}" text-anchor="middle" fill="#ffffff" font-size="9.5" font-weight="600" font-family="-apple-system,sans-serif">${isZh ? `过滤 ${filterInfo.conditionCount}` : `Filter ${filterInfo.conditionCount}`}</text>` +
            `</g>`
          );
        })()
      : "";
    const diagBadgeSvg =
      hasDiag || filterInfo
        ? `${filterPillSvg}${diagPillSvg}`
        : `<text x="${x + COL_W - 10}" y="${y + 22}" text-anchor="end" fill="#64748b" font-size="10" font-family="-apple-system,sans-serif">${escXml(s.dataShape)}</text>`;

    const foldClass = s.isFolded ? " spl-stage-folded" : "";
    stageParts.push(
      `<g class="spl-stage${foldClass}${isHighlighted ? " is-highlighted" : ""}" data-stage="${s.primaryStageIndex}" data-group-id="${escXml(s.id)}" data-folded="${s.isFolded}">` +
        (isHighlighted
          ? `<rect x="${x - 4}" y="${y - 4}" width="${COL_W + 8}" height="${colH + 8}" rx="15" fill="rgba(0,113,227,0.08)" stroke="rgba(0,113,227,0.35)" stroke-width="1" />`
          : "") +
        `<rect x="${x}" y="${y}" width="${COL_W}" height="${colH}" rx="12" fill="#ffffff" stroke="${strokeColor}" stroke-width="${strokeWidth}" />` +
        `<path d="M ${x + 12} ${y} H ${x + COL_W - 12} Q ${x + COL_W} ${y} ${x + COL_W} ${y + 12} V ${y + HEADER_H} H ${x} V ${y + 12} Q ${x} ${y} ${x + 12} ${y} Z" fill="${st.fill}" />` +
        `<line x1="${x}" y1="${y + HEADER_H}" x2="${x + COL_W}" y2="${y + HEADER_H}" stroke="#e2e8f0" stroke-width="1" />` +
        `<rect x="${x + 10}" y="${y + 10}" width="34" height="17" rx="8.5" fill="${st.badge}" />` +
        `<text x="${x + 27}" y="${y + 22}" text-anchor="middle" fill="#ffffff" font-size="9.5" font-weight="700" font-family="-apple-system,sans-serif">${isZh ? st.labelZh : st.labelEn}</text>` +
        `<text x="${x + 50}" y="${y + 22}" fill="#0f172a" font-size="12.5" font-weight="650" font-family="ui-monospace,SF Mono,monospace">${escXml(truncate(s.command, 14))}</text>` +
        diagBadgeSvg +
        `<text x="${x + 10}" y="${y + 44}" fill="#475569" font-size="10.5" font-family="ui-monospace,SF Mono,monospace">${escXml(truncate(s.snippet, 28))}</text>` +
        `<text x="${x + 10}" y="${y + 62}" fill="${s.isFolded ? "#0071e3" : s.dropsUnmentioned ? "#b45309" : "#64748b"}" font-size="9.5" font-weight="${s.isFolded || s.dropsUnmentioned ? "600" : "400"}" font-family="-apple-system,sans-serif">${escXml(stageMetaText)}</text>` +
      `</g>`,
    );

    for (let r = 0; r < items.length; r++) {
      const node = items[r]!;
      const nx = x + 10;
      const ny = y + HEADER_H + 12 + r * (ROW_H + ROW_GAP);
      const nw = COL_W - 20;
      const ac = ACTION_COLOR[node.action];
      anchors.set(node.id, { x: nx, y: ny, w: nw, h: ROW_H });

      const titleTip = node.expression
        ? `${node.field} (${node.action}): ${node.expression}`
        : node.sourceDetail
          ? `${node.field} (${node.action}): ${node.sourceDetail}`
          : `${node.field} (${node.action})`;

      nodeParts.push(
        `<g class="spl-node" tabindex="0" role="button" aria-label="${escXml(titleTip)}" data-node-id="${escXml(node.id)}" data-field="${escXml(node.field)}" data-stage="${node.stageIndex}" data-action="${node.action}">` +
          `<title>${escXml(titleTip)}</title>` +
          `<rect x="${nx}" y="${ny}" width="${nw}" height="${ROW_H}" rx="14" fill="${ac.bg}" stroke="${ac.stroke}" stroke-width="1" ${node.action === "dropped" ? 'stroke-dasharray="4 2"' : ""} />` +
          `<text x="${nx + 10}" y="${ny + 18}" fill="${ac.text}" font-size="11.5" font-weight="600" font-family="ui-monospace,SF Mono,monospace" ${node.action === "dropped" ? 'text-decoration="line-through"' : ""}>${escXml(truncate(node.field, 18))}</text>` +
          `<text x="${nx + nw - 9}" y="${ny + 17.5}" text-anchor="end" fill="${ac.text}" opacity="0.82" font-size="9.5" font-weight="600" font-family="-apple-system,sans-serif">${isZh ? ac.tagZh : ac.tagEn}</text>` +
        `</g>`,
      );
    }

    if (items.length === 0 && filterInfo && previewChips.length) {
      for (let r = 0; r < previewChips.length; r++) {
        const chip = previewChips[r]!;
        const nx = x + 10;
        const ny = y + HEADER_H + 12 + r * (ROW_H + ROW_GAP);
        const nw = COL_W - 20;
        nodeParts.push(
          `<g class="spl-stage-filter" tabindex="0" role="button" aria-label="${escXml(chip.tip)}" data-filter-stage="${filterInfo.stageIndex}" style="cursor:pointer">` +
            `<title>${escXml(chip.tip)}</title>` +
            `<rect x="${nx}" y="${ny}" width="${nw}" height="${ROW_H}" rx="14" fill="#f0f7ff" stroke="#93c5fd" stroke-width="1" />` +
            `<text x="${nx + 10}" y="${ny + 18}" fill="#1e3a8a" font-size="10.5" font-weight="600" font-family="ui-monospace,SF Mono,monospace">${escXml(truncate(chip.text, 20))}</text>` +
            `<text x="${nx + nw - 9}" y="${ny + 17.5}" text-anchor="end" fill="#0071e3" font-size="9" font-weight="700" font-family="-apple-system,sans-serif">${escXml(chip.tag)}</text>` +
          `</g>`,
        );
      }
    }
  }

  const seenEdges = new Set<string>();
  for (const edge of lineage.edges) {
    const fromId = nodeRemap.get(edge.fromNodeId) ?? edge.fromNodeId;
    const toId = nodeRemap.get(edge.toNodeId) ?? edge.toNodeId;
    if (fromId === toId) continue;
    const dedupeKey = `${fromId}=>${toId}`;
    if (seenEdges.has(dedupeKey)) continue;
    seenEdges.add(dedupeKey);

    const a = anchors.get(fromId);
    const b = anchors.get(toId);
    if (!a || !b || b.x <= a.x) continue;

    const x1 = a.x + a.w;
    const y1 = a.y + a.h / 2;
    const x2 = b.x;
    const y2 = b.y + b.h / 2;
    const span = Math.max(36, (x2 - x1) * 0.48);
    const d = `M ${x1} ${y1} C ${x1 + span} ${y1}, ${x2 - span} ${y2}, ${x2} ${y2}`;
    const color = EDGE_COLOR[edge.kind];
    const dash = edge.kind === "passthrough" ? ' stroke-dasharray="4 3"' : "";
    const tip = `${edge.fromField} -> ${edge.toField} (${edge.kind}${edge.label ? `: ${edge.label}` : ""})`;
    edgeParts.push(
      `<path class="spl-edge" data-edge-id="${escXml(edge.id)}" data-from="${escXml(fromId)}" data-to="${escXml(toId)}" data-from-field="${escXml(edge.fromField)}" data-to-field="${escXml(edge.toField)}" d="${d}" fill="none" stroke="${color}" stroke-width="1.65"${dash} marker-end="url(#spl-arrow-${edge.kind})"><title>${escXml(tip)}</title></path>`,
    );
  }

  const markerDefs = Object.entries(EDGE_COLOR)
    .map(
      ([kind, color]) =>
        `<marker id="spl-arrow-${kind}" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="${color}" /></marker>`,
    )
    .join("");

  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="SPL pipeline and field lineage diagram">` +
    `<defs>` +
    `<marker id="spl-arrow-muted" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="#cbd5e1" /></marker>` +
    markerDefs +
    `</defs>` +
    `<g class="spl-stages">${stageParts.join("")}</g>` +
    `<g class="spl-edges">${edgeParts.join("")}</g>` +
    `<g class="spl-nodes">${nodeParts.join("")}</g>` +
    `</svg>`;

  return { svg, width, height, lineage };
}

export function renderSplDiagramSvg(
  spl: string,
  options?: ValidateOptions & DiagramSvgOptions,
): RenderedDiagram {
  const res = validate(spl, options);
  if (!res.lineage) {
    return {
      svg: `<svg xmlns="http://www.w3.org/2000/svg" width="460" height="120" viewBox="0 0 460 120" role="img" aria-label="SPL parse error"><text x="230" y="64" text-anchor="middle" fill="#b91c1c" font-family="-apple-system,sans-serif" font-size="13">${escXml(res.errors[0]?.message ?? "Unable to parse SPL pipeline")}</text></svg>`,
      width: 460,
      height: 120,
      lineage: null,
    };
  }
  return renderLineageSvg(res.lineage, {
    ...options,
    stageDiagnostics: options?.stageDiagnostics ?? buildStageDiagnosticMap(res),
    filterStages: options?.filterStages ?? res.filterStages,
  });
}
