// Role: Deterministic, zero-DOM 1:1 readable vertical spatial SVG exporter from TopologyGraph.
import type { Locale, ValidationResult } from "@spl-validator/core";
import { buildTopologyGraph } from "./topologyModel.js";
import type { TopologyBuildOptions, TopologyRow, TopologyTheme } from "./topologyTypes.js";

function esc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

const THEME_SVG: Record<TopologyTheme, { bg: string; fg: string; bd: string }> = {
  source: { bg: "#eef2ff", fg: "#4f46e5", bd: "#c7d2fe" },
  rename: { bg: "#f5f3ff", fg: "#7c3aed", bd: "#ddd6fe" },
  eval: { bg: "#ecfdf5", fg: "#059669", bd: "#a7f3d0" },
  filter: { bg: "#f0f9ff", fg: "#0284c7", bd: "#bae6fd" },
  stats: { bg: "#fffbeb", fg: "#b45309", bd: "#fcd34d" },
  table: { bg: "#fffbeb", fg: "#b45309", bd: "#fde68a" },
  join: { bg: "#eef2ff", fg: "#4338ca", bd: "#c7d2fe" },
  utility: { bg: "#f1f5f9", fg: "#475569", bd: "#cbd5e1" },
  error: { bg: "#fff1f2", fg: "#e11d48", bd: "#fda4af" },
};

function rowSummaryLine(row: TopologyRow, isZh: boolean): string {
  if (row.kind === "eval_dag" && row.evalLayers?.length) {
    const l0 = row.evalLayers[0]!.map((b) => b.targetField).join(", ");
    const last = row.evalLayers.length > 1 ? ` -> ${row.evalLayers[row.evalLayers.length - 1]!.map((b) => b.targetField).join(", ")}` : "";
    return `${l0}${last}`;
  }
  if (row.kind === "filter_gate" && row.gateGroups?.length) {
    return row.gateGroups.map((g) => g.items.map((it) => (it.negated ? `NOT ${it.text}` : it.text)).join(g.op === "or" ? " OR " : " AND ")).join(" AND ");
  }
  if (row.kind === "transform" && row.mappings.length) {
    return row.mappings.map((m) => `${m.inputs.map((x) => x.field).join("+")} -> ${m.output.field}`).join(" ; ");
  }
  if (row.kind === "stats") {
    const by = row.byKeys?.length ? `BY ${row.byKeys.map((k) => k.field).join(", ")}` : "";
    const aggs = row.mappings.map((m) => m.output.field).join(", ");
    return [by, aggs].filter(Boolean).join(" | ");
  }
  if (row.kind === "projection") {
    return row.outputs.map((o) => o.field).join(", ");
  }
  if (row.kind === "tributary" && row.tributary) {
    return `${row.tributary.label} (${row.tributary.joinKeys.map((k) => k.field).join(", ")}) ${row.tributary.snippet}`;
  }
  if (row.kind === "source") {
    return row.macro?.definition ?? row.gateGroups?.map((g) => g.items.map((i) => i.text).join(" ")).join(" AND ") ?? row.subtitle;
  }
  return row.compactDetail ?? row.subtitle ?? (isZh ? "" : "");
}

function clipSvg(s: string, max: number): string {
  const clean = s.replace(/\s+/g, " ").trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

export function renderVerticalTopologySvg(
  result: ValidationResult,
  options?: TopologyBuildOptions & { locale?: Locale },
): { svg: string; width: number; height: number } {
  const isZh = (options?.locale ?? "zh-CN") === "zh-CN";
  const graph = buildTopologyGraph(result, options);
  if (!graph.rows.length) {
    const msg = result.errors[0]?.message ?? (isZh ? "无有效 SPL 管道" : "Empty SPL pipeline");
    return {
      svg: `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="100" viewBox="0 0 480 100"><text x="240" y="54" text-anchor="middle" fill="#be123c" font-family="-apple-system,sans-serif" font-size="13">${esc(msg)}</text></svg>`,
      width: 480,
      height: 100,
    };
  }

  const PAD = 20;
  const SPINE_X = PAD + 22;
  const CARD_W = 460;
  const BRANCH_X = PAD + 206;
  const BRANCH_W = 280;
  const MERGE_X = BRANCH_X + BRANCH_W + 32;
  const ROW_GAP = 16;

  let curY = PAD;
  let maxRight = PAD + CARD_W + PAD;
  const parts: string[] = [];
  const spineCenters: Array<{ topY: number; botY: number; color: string }> = [];

  for (const row of graph.rows) {
    const th = THEME_SVG[row.theme];
    const hasEvalBranches = row.kind === "eval_dag" && row.evalLayers && row.evalLayers[0]!.length >= 2;
    const hasOrBranches = row.kind === "filter_gate" && row.gateGroups?.length === 1 && row.gateGroups[0]!.op === "or" && row.gateGroups[0]!.items.length >= 2;

    if (hasEvalBranches && row.evalLayers) {
      const l0 = row.evalLayers[0]!;
      const pillH = 26;
      const pillGap = 6;
      const stackH = l0.length * pillH + (l0.length - 1) * pillGap;
      const rowH = Math.max(66, stackH);
      const cardH = 66;
      const cardY = curY + (rowH - cardH) / 2;
      const cardW = 172;
      spineCenters.push({ topY: cardY, botY: cardY + cardH, color: th.fg });

      parts.push(
        `<rect x="${PAD}" y="${cardY}" width="${cardW}" height="${cardH}" rx="12" fill="#ffffff" stroke="${th.bd}" stroke-width="1.2" />`,
        `<rect x="${PAD + 10}" y="${cardY + 12}" width="24" height="24" rx="7" fill="${th.bg}" stroke="${th.bd}" stroke-width="1" />`,
        `<text x="${PAD + 42}" y="${cardY + 28}" fill="#0f172a" font-family="ui-monospace,SFMono-Regular,Menlo,monospace" font-size="13" font-weight="700">${esc(row.command)}</text>`,
        `<text x="${PAD + 42}" y="${cardY + 46}" fill="#64748b" font-family="-apple-system,PingFang SC,sans-serif" font-size="11.5">${esc(clipSvg(row.subtitle, 22))}</text>`,
      );

      const outX = PAD + cardW;
      const outY = cardY + cardH / 2;
      const hasMerge = row.evalLayers.length > 1;
      const mergeY = curY + rowH / 2;

      l0.forEach((b, bi) => {
        const py = curY + bi * (pillH + pillGap);
        const midY = py + pillH / 2;
        const d = `M ${outX} ${outY} C ${outX + 18} ${outY}, ${BRANCH_X - 18} ${midY}, ${BRANCH_X} ${midY}`;
        parts.push(
          `<path d="${d}" fill="none" stroke="#6ee7b7" stroke-width="1.6" />`,
          `<rect x="${BRANCH_X}" y="${py}" width="${BRANCH_W}" height="${pillH}" rx="13" fill="#fcfffd" stroke="#a7f3d0" stroke-width="1" />`,
          `<text x="${BRANCH_X + 12}" y="${py + 17}" fill="#065f46" font-family="ui-monospace,SFMono-Regular,Menlo,monospace" font-size="11.5" font-weight="600">${esc(clipSvg(`+ ${b.targetField}  ${b.exprShort}`, 38))}</text>`,
        );
        if (hasMerge) {
          const md = `M ${BRANCH_X + BRANCH_W} ${midY} C ${BRANCH_X + BRANCH_W + 16} ${midY}, ${MERGE_X - 16} ${mergeY}, ${MERGE_X} ${mergeY}`;
          parts.push(`<path d="${md}" fill="none" stroke="#34d399" stroke-width="1.6" />`);
        }
      });

      if (hasMerge) {
        const mergeLbl = row.evalLayers[row.evalLayers.length - 1]!.map((b) => `+ ${b.targetField}`).join(", ");
        const mw = Math.max(120, Math.min(200, mergeLbl.length * 8 + 24));
        parts.push(
          `<rect x="${MERGE_X}" y="${mergeY - 14}" width="${mw}" height="28" rx="14" fill="#ecfdf5" stroke="#34d399" stroke-width="1.2" />`,
          `<text x="${MERGE_X + mw / 2}" y="${mergeY + 4}" text-anchor="middle" fill="#065f46" font-family="ui-monospace,SFMono-Regular,Menlo,monospace" font-size="12" font-weight="700">${esc(clipSvg(mergeLbl, 24))}</text>`,
        );
        maxRight = Math.max(maxRight, MERGE_X + mw + PAD);
      } else {
        maxRight = Math.max(maxRight, BRANCH_X + BRANCH_W + PAD);
      }

      curY += rowH + ROW_GAP;
      continue;
    }

    if (hasOrBranches && row.gateGroups) {
      const items = row.gateGroups[0]!.items;
      const pillH = 26;
      const pillGap = 6;
      const stackH = items.length * pillH + (items.length - 1) * pillGap;
      const rowH = Math.max(60, stackH);
      const cardH = 58;
      const cardY = curY + (rowH - cardH) / 2;
      const cardW = 172;
      spineCenters.push({ topY: cardY, botY: cardY + cardH, color: th.fg });

      parts.push(
        `<rect x="${PAD}" y="${cardY}" width="${cardW}" height="${cardH}" rx="12" fill="#ffffff" stroke="${th.bd}" stroke-width="1.2" />`,
        `<rect x="${PAD + 10}" y="${cardY + 11}" width="24" height="24" rx="7" fill="${th.bg}" stroke="${th.bd}" stroke-width="1" />`,
        `<text x="${PAD + 42}" y="${cardY + 27}" fill="#0f172a" font-family="ui-monospace,SFMono-Regular,Menlo,monospace" font-size="13" font-weight="700">${esc(row.command)}</text>`,
        `<text x="${PAD + 42}" y="${cardY + 44}" fill="#64748b" font-family="-apple-system,PingFang SC,sans-serif" font-size="11.5">${esc(row.subtitle)}</text>`,
      );

      const outX = PAD + cardW;
      const outY = cardY + cardH / 2;
      const mergeY = curY + rowH / 2;

      items.forEach((it, ii) => {
        const py = curY + ii * (pillH + pillGap);
        const midY = py + pillH / 2;
        const d1 = `M ${outX} ${outY} C ${outX + 18} ${outY}, ${BRANCH_X - 18} ${midY}, ${BRANCH_X} ${midY}`;
        const d2 = `M ${BRANCH_X + BRANCH_W} ${midY} C ${BRANCH_X + BRANCH_W + 16} ${midY}, ${MERGE_X - 16} ${mergeY}, ${MERGE_X} ${mergeY}`;
        parts.push(
          `<path d="${d1}" fill="none" stroke="#7dd3fc" stroke-width="1.6" />`,
          `<path d="${d2}" fill="none" stroke="#7dd3fc" stroke-width="1.6" />`,
          `<rect x="${BRANCH_X}" y="${py}" width="${BRANCH_W}" height="${pillH}" rx="13" fill="${it.negated ? "#fff8f9" : "#fbfdff"}" stroke="${it.negated ? "#fecdd3" : "#bae6fd"}" stroke-width="1" />`,
          `<text x="${BRANCH_X + 12}" y="${py + 17}" fill="${it.negated ? "#9f1239" : "#0c4a6e"}" font-family="ui-monospace,SFMono-Regular,Menlo,monospace" font-size="11.5" font-weight="600">${esc(clipSvg((it.negated ? "NOT " : "") + it.text, 38))}</text>`,
        );
      });

      const mw = 96;
      parts.push(
        `<rect x="${MERGE_X}" y="${mergeY - 13}" width="${mw}" height="26" rx="13" fill="#e0f2fe" stroke="#bae6fd" stroke-width="1" />`,
        `<text x="${MERGE_X + mw / 2}" y="${mergeY + 4}" text-anchor="middle" fill="#0369a1" font-family="-apple-system,PingFang SC,sans-serif" font-size="11.5" font-weight="700">${isZh ? "任一满足" : "OR"}</text>`,
      );
      maxRight = Math.max(maxRight, MERGE_X + mw + PAD);
      curY += rowH + ROW_GAP;
      continue;
    }

    // Standard single card
    const isCompact = row.kind === "compact";
    const cardH = isCompact ? 42 : 66;
    const summary = clipSvg(rowSummaryLine(row, isZh), 56);
    spineCenters.push({ topY: curY, botY: curY + cardH, color: th.fg });

    parts.push(
      `<rect x="${PAD}" y="${curY}" width="${CARD_W}" height="${cardH}" rx="12" fill="#ffffff" stroke="${th.bd}" stroke-width="1.2" />`,
      `<rect x="${PAD + 10}" y="${curY + (isCompact ? 9 : 11)}" width="24" height="24" rx="7" fill="${th.bg}" stroke="${th.bd}" stroke-width="1" />`,
      `<text x="${PAD + 42}" y="${curY + (isCompact ? 25 : 27)}" fill="#0f172a" font-family="ui-monospace,SFMono-Regular,Menlo,monospace" font-size="13" font-weight="700">${esc(row.command)}${row.macro ? ` ${esc(row.macro.rawCall)}` : ""}</text>`,
      `<text x="${PAD + CARD_W - 12}" y="${curY + (isCompact ? 25 : 27)}" text-anchor="end" fill="#94a3b8" font-family="ui-monospace,SFMono-Regular,Menlo,monospace" font-size="11">L${row.origLine}</text>`,
    );
    if (isCompact && summary) {
      parts.push(`<text x="${PAD + 148}" y="${curY + 25}" fill="#475569" font-family="ui-monospace,SFMono-Regular,Menlo,monospace" font-size="11.5">${esc(clipSvg(summary, 36))}</text>`);
    } else if (!isCompact && summary) {
      parts.push(`<text x="${PAD + 42}" y="${curY + 49}" fill="#475569" font-family="ui-monospace,SFMono-Regular,Menlo,monospace" font-size="11.5">${esc(summary)}</text>`);
    }
    curY += cardH + ROW_GAP;
  }

  // Spine vertical connectors behind cards
  const spineLines: string[] = [];
  for (let i = 0; i + 1 < spineCenters.length; i++) {
    const a = spineCenters[i]!;
    const b = spineCenters[i + 1]!;
    spineLines.push(`<line x1="${SPINE_X}" y1="${a.botY}" x2="${SPINE_X}" y2="${b.topY}" stroke="#cbd5e1" stroke-width="2" />`);
  }

  const width = Math.max(540, Math.ceil(maxRight));
  const height = Math.max(120, Math.ceil(curY + 8));
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="SPL vertical topology diagram">` +
    `<rect width="${width}" height="${height}" fill="#f6f8fb" />` +
    `<g class="spl-spine">${spineLines.join("")}</g>` +
    `<g class="spl-cards">${parts.join("")}</g>` +
    `</svg>`;

  return { svg, width, height };
}
