// Role: Deterministic, zero-DOM SVG generator and layout engine for interactive SPL pipeline and field-lineage graphs.
import { validate } from "@spl-validator/core";
import type { FieldLineageGraph, FieldNode, LineageEdge, StageLineage, ValidateOptions } from "@spl-validator/core";

export interface DiagramSvgOptions {
  /** Maximum field pills displayed inside a single stage column before collapsing extras. */
  maxFieldsPerStage?: number;
  /** Show dropped fields explicitly at transforming boundaries. */
  showDropped?: boolean;
}

export interface RenderedDiagram {
  svg: string;
  width: number;
  height: number;
  lineage: FieldLineageGraph | null;
}

const STAGE_STYLE: Record<StageLineage["category"], { fill: string; stroke: string; badge: string; label: string }> = {
  generating: { fill: "#eef2ff", stroke: "#6366f1", badge: "#3e63dd", label: "GEN" },
  streaming: { fill: "#f0fdfa", stroke: "#14b8a6", badge: "#0f766e", label: "STR" },
  transforming: { fill: "#fffbeb", stroke: "#f59e0b", badge: "#b45309", label: "XFM" },
  orchestrating: { fill: "#f5f3ff", stroke: "#8b5cf6", badge: "#6d28d9", label: "ORC" },
};

const ACTION_COLOR: Record<FieldNode["action"], { bg: string; stroke: string; text: string; tag: string }> = {
  source: { bg: "#f8fafc", stroke: "#cbd5e1", text: "#334155", tag: "src" },
  created: { bg: "#ecfdf5", stroke: "#34d399", text: "#065f46", tag: "new" },
  modified: { bg: "#eff6ff", stroke: "#60a5fa", text: "#1e40af", tag: "mod" },
  renamed: { bg: "#f5f3ff", stroke: "#a78bfa", text: "#5b21b6", tag: "as" },
  extracted: { bg: "#ecfeff", stroke: "#22d3ee", text: "#155e75", tag: "ext" },
  enriched: { bg: "#eff6ff", stroke: "#0071e3", text: "#005bb5", tag: "lkp" },
  aggregated: { bg: "#fffbeb", stroke: "#fbbf24", text: "#92400e", tag: "agg" },
  grouped: { bg: "#eef2ff", stroke: "#818cf8", text: "#3730a3", tag: "by" },
  passthrough: { bg: "#ffffff", stroke: "#cbd5e1", text: "#475569", tag: "pass" },
  dropped: { bg: "#fef2f2", stroke: "#fca5a5", text: "#991b1b", tag: "drop" },
  missing: { bg: "#fef2f2", stroke: "#ef4444", text: "#991b1b", tag: "miss" },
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

export function renderLineageSvg(lineage: FieldLineageGraph, options?: DiagramSvgOptions): RenderedDiagram {
  const maxFields = options?.maxFieldsPerStage ?? 12;
  const showDropped = options?.showDropped ?? true;
  const stages = lineage.stages;

  if (!stages.length) {
    return {
      svg: `<svg xmlns="http://www.w3.org/2000/svg" width="420" height="120" viewBox="0 0 420 120" role="img" aria-label="Empty SPL pipeline"><text x="210" y="64" text-anchor="middle" fill="#64748b" font-family="-apple-system,sans-serif" font-size="13">Enter an SPL query to render pipeline &amp; field lineage</text></svg>`,
      width: 420,
      height: 120,
      lineage,
    };
  }

  const PAD_X = 28;
  const PAD_Y = 24;
  const COL_W = 212;
  const COL_GAP = 64;
  const HEADER_H = 66;
  const ROW_H = 28;
  const ROW_GAP = 7;

  // Group display nodes per stage (active + written + optionally dropped summary)
  const nodesByStage = new Map<number, FieldNode[]>();
  for (const s of stages) nodesByStage.set(s.stageIndex, []);
  for (const n of lineage.nodes) {
    const arr = nodesByStage.get(n.stageIndex);
    if (arr && !arr.some((x) => x.id === n.id)) arr.push(n);
  }

  // Add synthetic dropped pills on transforming/projection boundaries so drops are visually obvious
  if (showDropped) {
    for (const s of stages) {
      const arr = nodesByStage.get(s.stageIndex)!;
      const droppedToShow = s.dropped.filter((f) => !f.startsWith("_")).slice(0, 4);
      for (const df of droppedToShow) {
        if (!arr.some((n) => n.field === df)) {
          arr.push({ id: `drop_s${s.stageIndex}:${df}`, stageIndex: s.stageIndex, field: df, action: "dropped" });
        }
      }
    }
  }

  // Ensure every edge endpoint exists in its stage list and clamp display rows cleanly
  const maxRows = Math.max(
    2,
    ...stages.map((s) => Math.min(maxFields, nodesByStage.get(s.stageIndex)!.length)),
  );
  const colBodyH = HEADER_H + 14 + maxRows * (ROW_H + ROW_GAP) + 14;
  const width = PAD_X * 2 + stages.length * COL_W + Math.max(0, stages.length - 1) * COL_GAP;
  const height = PAD_Y * 2 + colBodyH;

  // Compute node anchor coordinates
  const anchors = new Map<string, { x: number; y: number; w: number; h: number }>();
  const stageParts: string[] = [];
  const nodeParts: string[] = [];
  const edgeParts: string[] = [];

  for (let idx = 0; idx < stages.length; idx++) {
    const s = stages[idx]!;
    const x = PAD_X + idx * (COL_W + COL_GAP);
    const y = PAD_Y;
    const st = STAGE_STYLE[s.category];
    const items = nodesByStage.get(s.stageIndex)!.slice(0, maxFields);
    const colH = Math.max(HEADER_H + 44, HEADER_H + 14 + items.length * (ROW_H + ROW_GAP) + 14);

    // Inter-stage pipeline flow arrow
    if (idx > 0) {
      const prevX = PAD_X + (idx - 1) * (COL_W + COL_GAP) + COL_W;
      const arrowY = y + 32;
      edgeParts.push(
        `<path d="M ${prevX} ${arrowY} L ${x - 6} ${arrowY}" stroke="#cbd5e1" stroke-width="1.6" fill="none" marker-end="url(#spl-arrow-muted)" />`,
      );
    }

    // Stage container card
    stageParts.push(
      `<g class="spl-stage" data-stage="${s.stageIndex}">` +
        `<rect x="${x}" y="${y}" width="${COL_W}" height="${colH}" rx="12" fill="#ffffff" stroke="${s.dropsUnmentioned ? "#f59e0b" : "#dce3ec"}" stroke-width="${s.dropsUnmentioned ? "1.5" : "1"}" />` +
        `<path d="M ${x + 12} ${y} H ${x + COL_W - 12} Q ${x + COL_W} ${y} ${x + COL_W} ${y + 12} V ${y + HEADER_H} H ${x} V ${y + 12} Q ${x} ${y} ${x + 12} ${y} Z" fill="${st.fill}" />` +
        `<line x1="${x}" y1="${y + HEADER_H}" x2="${x + COL_W}" y2="${y + HEADER_H}" stroke="#e2e8f0" stroke-width="1" />` +
        `<rect x="${x + 10}" y="${y + 10}" width="34" height="17" rx="8.5" fill="${st.badge}" />` +
        `<text x="${x + 27}" y="${y + 22}" text-anchor="middle" fill="#ffffff" font-size="9.5" font-weight="700" font-family="-apple-system,sans-serif">${st.label}</text>` +
        `<text x="${x + 50}" y="${y + 22}" fill="#0f172a" font-size="12.5" font-weight="650" font-family="ui-monospace,SF Mono,monospace">${escXml(truncate(s.command, 17))}</text>` +
        `<text x="${x + COL_W - 10}" y="${y + 22}" text-anchor="end" fill="#64748b" font-size="10" font-family="-apple-system,sans-serif">${escXml(s.dataShape)}</text>` +
        `<text x="${x + 10}" y="${y + 42}" fill="#475569" font-size="10.5" font-family="ui-monospace,SF Mono,monospace">${escXml(truncate(s.snippet, 28))}</text>` +
        (s.dropsUnmentioned
          ? `<text x="${x + 10}" y="${y + 57}" fill="#b45309" font-size="9.5" font-weight="600" font-family="-apple-system,sans-serif">drops ${s.dropped.length} unmentioned field${s.dropped.length === 1 ? "" : "s"}</text>`
          : `<text x="${x + 10}" y="${y + 57}" fill="#64748b" font-size="9.5" font-family="-apple-system,sans-serif">stage ${s.stageIndex + 1} · ${s.activeFields.length} active</text>`) +
      `</g>`,
    );

    // Field pills inside this stage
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
          `<text x="${nx + nw - 9}" y="${ny + 17.5}" text-anchor="end" fill="${ac.text}" opacity="0.78" font-size="9.5" font-weight="600" font-family="-apple-system,sans-serif">${ac.tag}</text>` +
        `</g>`,
      );
    }
  }

  // Smooth cubic Bezier edges linking upstream -> downstream field anchors
  for (const edge of lineage.edges) {
    const a = anchors.get(edge.fromNodeId);
    const b = anchors.get(edge.toNodeId);
    if (!a || !b) continue;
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
      `<path class="spl-edge" data-edge-id="${escXml(edge.id)}" data-from="${escXml(edge.fromNodeId)}" data-to="${escXml(edge.toNodeId)}" data-from-field="${escXml(edge.fromField)}" data-to-field="${escXml(edge.toField)}" d="${d}" fill="none" stroke="${color}" stroke-width="1.65"${dash} marker-end="url(#spl-arrow-${edge.kind})"><title>${escXml(tip)}</title></path>`,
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

/**
 * Pure standalone SVG generator (works in Node SSR / static site generators as well as browsers).
 */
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
  return renderLineageSvg(res.lineage, options);
}
