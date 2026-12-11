// Role: Interactive spatial topology canvas with pixel-exact Bezier connectors and zero-collision single-color field lineage ribbons.
import type { Locale, ValidationResult } from "@spl-validator/core";
import { buildTopologyGraph } from "./topologyModel.js";
import type { TopologyGraph } from "./topologyTypes.js";
import { renderTopologyRowHtml } from "./topologyHtml.js";

const SVG_NS = "http://www.w3.org/2000/svg";

export interface SpatialCanvasOptions {
  stageHost: HTMLElement;
  result: ValidationResult;
  locale: Locale;
  foldAdjacent: boolean;
  expandedGroups: ReadonlySet<string>;
  highlightedStage: number | null;
  focusedField: string | null;
  onSelectSpan: (startOffset: number, endOffset: number, stageIndex: number) => void;
  onToggleField: (field: string | null) => void;
  onToggleFoldGroup: (groupId: string) => void;
  onOpenDiagStage: (stageIndex: number) => void;
  onOpenFilterStage?: (stageIndex: number) => void;
}

export interface SpatialCanvasHandle {
  graph: TopologyGraph;
  updateFocus: (field: string | null, locked: boolean) => void;
  updateHighlightStage: (stageIndex: number | null) => void;
  redrawEdges: () => void;
  destroy: () => void;
}

function elSvg(tag: string, attrs: Record<string, string>): SVGElement {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  return el;
}

function cubicH(x1: number, y1: number, x2: number, y2: number): string {
  const dx = Math.max(24, Math.abs(x2 - x1) * 0.5);
  return `M ${x1.toFixed(1)} ${y1.toFixed(1)} C ${(x1 + dx).toFixed(1)} ${y1.toFixed(1)}, ${(x2 - dx).toFixed(1)} ${y2.toFixed(1)}, ${x2.toFixed(1)} ${y2.toFixed(1)}`;
}

function estimateTagWidth(label: string): number {
  let px = 14;
  for (const ch of label) px += ch.charCodeAt(0) > 127 ? 11.2 : 6.6;
  return Math.max(46, Math.ceil(px));
}

export function mountSpatialTopologyCanvas(opts: SpatialCanvasOptions): SpatialCanvasHandle {
  const isZh = opts.locale === "zh-CN";
  const graph = buildTopologyGraph(opts.result, {
    locale: opts.locale,
    foldAdjacent: opts.foldAdjacent,
    expandedGroupIds: opts.expandedGroups,
  });

  if (!graph.rows.length) {
    const errMsg = opts.result.errors[0]?.message ?? (isZh ? "输入 SPL 语句后将自动生成交互拓扑图" : "Enter SPL to render topology");
    opts.stageHost.innerHTML = `<div class="wb-empty" style="padding:48px 20px">${errMsg.replace(/[<>&"]/g, "")}</div>`;
    return { graph, updateFocus: () => {}, updateHighlightStage: () => {}, redrawEdges: () => {}, destroy: () => {} };
  }

  opts.stageHost.innerHTML =
    `<div class="tp-stage" data-role="tp-stage">` +
    `<svg class="tp-svg tp-base-svg" data-role="base-svg"></svg>` +
    `<div class="tp-rows" data-role="rows-layer">` +
    graph.rows.map((r, i) => renderTopologyRowHtml(r, i, graph.rows.length, isZh, opts.highlightedStage)).join("") +
    `</div>` +
    `<svg class="tp-svg tp-lin-svg" data-role="lin-svg"></svg>` +
    `</div>`;

  const stageEl = opts.stageHost.querySelector<HTMLElement>('[data-role="tp-stage"]')!;
  const baseSvg = opts.stageHost.querySelector<SVGSVGElement>('[data-role="base-svg"]')!;
  const linSvg = opts.stageHost.querySelector<SVGSVGElement>('[data-role="lin-svg"]')!;

  let activeField: string | null = opts.focusedField;
  let hoverField: string | null = null;

  const portPos = (name: string): { x: number; y: number } | null => {
    const el = stageEl.querySelector<HTMLElement>(`[data-p="${name}"]`);
    if (!el) return null;
    const sr = stageEl.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    if (!sr.width && !sr.height) return null;
    return { x: r.left - sr.left + r.width / 2, y: r.top - sr.top + r.height / 2 };
  };

  const redrawBaseEdges = () => {
    baseSvg.innerHTML = "";
    const sr = stageEl.getBoundingClientRect();
    if (!sr.width || !sr.height) return;
    baseSvg.setAttribute("viewBox", `0 0 ${sr.width.toFixed(1)} ${sr.height.toFixed(1)}`);

    // 1. Vertical spine connections (bottom port -> next row top port)
    for (let i = 0; i + 1 < graph.rows.length; i++) {
      const a = portPos(`${graph.rows[i]!.id}-b`);
      const b = portPos(`${graph.rows[i + 1]!.id}-t`);
      if (!a || !b) continue;
      baseSvg.appendChild(
        elSvg("path", {
          d: `M ${a.x.toFixed(1)} ${a.y.toFixed(1)} L ${b.x.toFixed(1)} ${b.y.toFixed(1)}`,
          stroke: "#cbd5e1",
          "stroke-width": "2",
          fill: "none",
        }),
      );
    }

    // 2. Branching Bezier connectors (eval_dag, OR railroad, join/subsearch tributaries)
    for (const row of graph.rows) {
      if (row.kind === "eval_dag" && row.evalLayers?.length) {
        const outP = portPos(`${row.id}-out`);
        const layer0 = row.evalLayers[0]!;
        if (outP) {
          for (const b of layer0) {
            const lp = portPos(`${b.id}-l`);
            if (lp) baseSvg.appendChild(elSvg("path", { d: cubicH(outP.x, outP.y, lp.x, lp.y), stroke: "#6ee7b7", "stroke-width": "1.8", fill: "none" }));
          }
        }
        for (let li = 0; li + 1 < row.evalLayers.length; li++) {
          for (const prev of row.evalLayers[li]!) {
            const pr = portPos(`${prev.id}-r`);
            if (!pr) continue;
            for (const nxt of row.evalLayers[li + 1]!) {
              const nl = portPos(`${nxt.id}-l`);
              if (nl) baseSvg.appendChild(elSvg("path", { d: cubicH(pr.x, pr.y, nl.x, nl.y), stroke: "#34d399", "stroke-width": "1.8", fill: "none" }));
            }
          }
        }
      } else if (row.kind === "filter_gate" && row.gateGroups?.length === 1 && row.gateGroups[0]!.op === "or" && row.gateGroups[0]!.items.length >= 2) {
        const outP = portPos(`${row.id}-out`);
        const mergeP = portPos(`${row.id}-ml`);
        for (const it of row.gateGroups[0]!.items) {
          const lp = portPos(`${it.id}-l`);
          const rp = portPos(`${it.id}-r`);
          if (outP && lp) baseSvg.appendChild(elSvg("path", { d: cubicH(outP.x, outP.y, lp.x, lp.y), stroke: "#7dd3fc", "stroke-width": "1.8", fill: "none" }));
          if (rp && mergeP) baseSvg.appendChild(elSvg("path", { d: cubicH(rp.x, rp.y, mergeP.x, mergeP.y), stroke: "#7dd3fc", "stroke-width": "1.8", fill: "none" }));
        }
      } else if (row.kind === "tributary") {
        const outP = portPos(`${row.id}-out`);
        const tl = portPos(`${row.id}-tl`);
        if (outP && tl) {
          baseSvg.appendChild(
            elSvg("path", {
              d: cubicH(outP.x, outP.y, tl.x, tl.y),
              stroke: "#818cf8",
              "stroke-width": "1.9",
              ...(row.tributary?.kind === "subsearch" ? { "stroke-dasharray": "5 4" } : {}),
              fill: "none",
            }),
          );
        }
      }
    }
  };

  const drawLineageOverlay = (fieldName: string | null) => {
    linSvg.innerHTML = "";
    stageEl.classList.toggle("has-lin", Boolean(fieldName));
    stageEl.querySelectorAll(".is-lin-hit, .is-lin-err, .is-fc-hit, .is-fc-err").forEach((el) => {
      el.classList.remove("is-lin-hit", "is-lin-err", "is-fc-hit", "is-fc-err");
    });
    if (!fieldName) return;

    const trace = graph.lineageIndex.traceField(fieldName);
    const involvedFields = new Set([fieldName, ...trace.upstreamFields, ...trace.downstreamFields]);

    // Highlight matching cards, pills, and field chips (single Apple Blue focus color; Rose ONLY for drop/broken)
    for (const row of graph.rows) {
      let rowRole: "hit" | "err" | null = null;
      for (const sIdx of row.memberStages) {
        const r = trace.stageRoles.get(sIdx);
        if (r === "broken") rowRole = "err";
        else if (r && rowRole !== "err") rowRole = "hit";
      }
      if (!rowRole) continue;
      const cls = rowRole === "err" ? "is-lin-err" : "is-lin-hit";
      const card = stageEl.querySelector(`[data-card="${row.id}"]`);
      card?.classList.add(cls);
      stageEl.querySelector(`[data-trib="${row.id}"]`)?.classList.add(cls);
      stageEl.querySelectorAll<HTMLElement>(`[data-row="${row.id}"] .tp-pill`).forEach((pill) => {
        const f = pill.dataset.fchip;
        const stNum = pill.dataset.stages ? Number(pill.dataset.stages) : -1;
        if ((f && involvedFields.has(f)) || (stNum >= 0 && trace.stageRoles.has(stNum))) {
          pill.classList.add(cls);
        }
      });
    }

    stageEl.querySelectorAll<HTMLElement>("[data-fchip]").forEach((chip) => {
      const f = chip.dataset.fchip;
      if (!f || !involvedFields.has(f)) return;
      const isBrokenChip = chip.classList.contains("tp-fchip--dropped") && f === fieldName;
      chip.classList.add(isBrokenChip ? "is-fc-err" : "is-fc-hit");
    });

    // Draw crossing-free right-channel Bezier ribbon connecting touched rows
    const sr = stageEl.getBoundingClientRect();
    if (!sr.width || !sr.height) return;
    linSvg.setAttribute("viewBox", `0 0 ${sr.width.toFixed(1)} ${sr.height.toFixed(1)}`);

    const rowPoints: Array<{ x: number; y: number; label: string; dashed: boolean; broken: boolean }> = [];
    for (const row of graph.rows) {
      const ev = trace.events.find((e) => row.memberStages.includes(e.stageIndex));
      if (!ev) continue;
      const rowEl = stageEl.querySelector<HTMLElement>(`[data-row="${row.id}"]`);
      if (!rowEl) continue;
      const rr = rowEl.getBoundingClientRect();
      const rightEdge = Math.max(...Array.from(rowEl.children).map((ch) => ch.getBoundingClientRect().right));
      rowPoints.push({
        x: rightEdge - sr.left + 4,
        y: rr.top - sr.top + rr.height / 2,
        label: isZh ? ev.labelZh : ev.labelEn,
        dashed: ev.dashed,
        broken: ev.role === "broken",
      });
    }

    if (!rowPoints.length) return;
    const maxTagW = Math.max(...rowPoints.map((p) => estimateTagWidth(p.label)));
    const maxRightEdge = Math.max(...rowPoints.map((p) => p.x));
    const busX = Math.min(Math.max(maxRightEdge + 12, sr.width - maxTagW - 14), maxRightEdge + 16);

    for (let i = 0; i < rowPoints.length; i++) {
      const p = rowPoints[i]!;
      const col = p.broken ? "#e11d48" : "#0071e3";
      // Horizontal stub from row right edge to bus
      linSvg.appendChild(
        elSvg("path", {
          d: `M ${p.x.toFixed(1)} ${p.y.toFixed(1)} L ${busX.toFixed(1)} ${p.y.toFixed(1)}`,
          stroke: col,
          "stroke-width": "1.8",
          ...(p.dashed ? { "stroke-dasharray": "4 3" } : {}),
          fill: "none",
        }),
      );
      if (i + 1 < rowPoints.length) {
        const nxt = rowPoints[i + 1]!;
        const segCol = nxt.broken ? "#e11d48" : "#0071e3";
        const path = elSvg("path", {
          d: `M ${busX.toFixed(1)} ${p.y.toFixed(1)} L ${busX.toFixed(1)} ${nxt.y.toFixed(1)}`,
          stroke: segCol,
          "stroke-width": "2.2",
          fill: "none",
        });
        if (nxt.dashed || nxt.broken) path.classList.add("tp-lin-anim");
        linSvg.appendChild(path);
      }
      // Clean dot + readable pill label
      linSvg.appendChild(elSvg("circle", { cx: busX.toFixed(1), cy: p.y.toFixed(1), r: "4", fill: col, stroke: "#ffffff", "stroke-width": "1.6" }));
      const tw = estimateTagWidth(p.label);
      const tx = busX + 9;
      linSvg.appendChild(
        elSvg("rect", {
          x: tx.toFixed(1),
          y: (p.y - 10).toFixed(1),
          width: String(tw),
          height: "20",
          rx: "10",
          fill: p.broken ? "#fff1f2" : "#eff6ff",
          stroke: p.broken ? "#fda4af" : "#93c5fd",
          "stroke-width": "1",
        }),
      );
      const txt = elSvg("text", {
        x: (tx + tw / 2).toFixed(1),
        y: (p.y + 3.8).toFixed(1),
        "text-anchor": "middle",
        fill: p.broken ? "#be123c" : "#005bb5",
        "font-size": "11",
        "font-weight": "600",
        "font-family": "-apple-system, BlinkMacSystemFont, PingFang SC, sans-serif",
      });
      txt.textContent = p.label;
      linSvg.appendChild(txt);
    }
  };

  // Wire interactions (cards, branch pills, field chips, fold toggle, filter detail toggle, diagnostic jump)
  stageEl.addEventListener("click", (e) => {
    const target = e.target as HTMLElement;
    const diagBtn = target.closest<HTMLElement>("[data-open-diag]");
    if (diagBtn) {
      e.stopPropagation();
      opts.onOpenDiagStage(Number(diagBtn.dataset.openDiag));
      return;
    }
    const foldBtn = target.closest<HTMLElement>("[data-toggle-fold]");
    if (foldBtn?.dataset.toggleFold) {
      e.stopPropagation();
      opts.onToggleFoldGroup(foldBtn.dataset.toggleFold);
      return;
    }
    const openFtBtn = target.closest<HTMLElement>("[data-open-filter-tree]");
    if (openFtBtn) {
      e.stopPropagation();
      opts.onOpenFilterStage?.(Number(openFtBtn.dataset.openFilterTree));
      return;
    }
    const filterBtn = target.closest<HTMLElement>("[data-toggle-filter]");
    if (filterBtn) {
      e.stopPropagation();
      const box = stageEl.querySelector<HTMLElement>(`[data-filter-detail="${filterBtn.dataset.toggleFilter}"]`);
      if (box) {
        box.hidden = !box.hidden;
        requestAnimationFrame(() => {
          redrawBaseEdges();
          drawLineageOverlay(activeField ?? hoverField);
        });
      }
      return;
    }
    const fchip = target.closest<HTMLElement>("[data-fchip]");
    if (fchip?.dataset.fchip) {
      e.stopPropagation();
      const f = fchip.dataset.fchip;
      if (fchip.dataset.spanS) {
        const stIdx = Number(fchip.dataset.stages ?? fchip.closest<HTMLElement>("[data-row]")?.dataset.stages?.split(",")[0] ?? 0);
        opts.onSelectSpan(Number(fchip.dataset.spanS), Number(fchip.dataset.spanE ?? fchip.dataset.spanS), stIdx);
      }
      opts.onToggleField(activeField === f ? null : f);
      return;
    }
    const leaf = target.closest<HTMLElement>("[data-gate-leaf]");
    if (leaf?.dataset.spanS) {
      e.stopPropagation();
      const stIdx = Number(leaf.closest<HTMLElement>("[data-row]")?.dataset.stages?.split(",")[0] ?? 0);
      opts.onSelectSpan(Number(leaf.dataset.spanS), Number(leaf.dataset.spanE ?? leaf.dataset.spanS), stIdx);
      return;
    }
    const card = target.closest<HTMLElement>("[data-card]");
    if (card?.dataset.spanS) {
      const stIdx = Number(card.dataset.stages?.split(",")[0] ?? 0);
      opts.onSelectSpan(Number(card.dataset.spanS), Number(card.dataset.spanE ?? card.dataset.spanS), stIdx);
    }
  });

  stageEl.addEventListener("toggle", () => {
    requestAnimationFrame(() => {
      redrawBaseEdges();
      drawLineageOverlay(activeField ?? hoverField);
    });
  }, true);

  // Zero-flicker hover lineage preview (only when no field is click-locked)
  stageEl.addEventListener("pointerover", (e) => {
    if (activeField) return;
    const fchip = (e.target as HTMLElement).closest<HTMLElement>("[data-fchip]");
    const f = fchip?.dataset.fchip ?? null;
    if (f !== hoverField) {
      hoverField = f;
      drawLineageOverlay(hoverField);
    }
  });
  stageEl.addEventListener("pointerleave", () => {
    if (!activeField && hoverField) {
      hoverField = null;
      drawLineageOverlay(null);
    }
  });

  // Re-measure Bezier ports whenever details expand or split pane resizes
  let ro: ResizeObserver | null = null;
  if (typeof ResizeObserver !== "undefined") {
    ro = new ResizeObserver(() => {
      redrawBaseEdges();
      drawLineageOverlay(activeField ?? hoverField);
    });
    ro.observe(stageEl);
  }
  stageEl.querySelectorAll("details").forEach((d) => {
    d.addEventListener("toggle", () => {
      requestAnimationFrame(() => {
        redrawBaseEdges();
        drawLineageOverlay(activeField ?? hoverField);
      });
    });
  });

  const redrawAll = () => {
    redrawBaseEdges();
    drawLineageOverlay(activeField ?? hoverField);
  };
  if (typeof requestAnimationFrame === "function") requestAnimationFrame(redrawAll);
  else redrawAll();

  return {
    graph,
    updateFocus: (field) => {
      activeField = field;
      hoverField = null;
      drawLineageOverlay(activeField);
    },
    updateHighlightStage: (stageIdx) => {
      stageEl.querySelectorAll<HTMLElement>("[data-card]").forEach((card) => {
        const stages = (card.dataset.stages ?? "").split(",").map(Number);
        const match = stageIdx !== null && stages.includes(stageIdx);
        card.classList.toggle("is-selected", match);
        if (match && typeof card.scrollIntoView === "function") {
          card.scrollIntoView({ block: "nearest", behavior: "smooth" });
        }
      });
    },
    redrawEdges: redrawAll,
    destroy: () => {
      ro?.disconnect();
      ro = null;
    },
  };
}
