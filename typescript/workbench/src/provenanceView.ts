// Role: Focus+Context graph traversal and provenance inspector bar for @spl-validator/workbench.
import type { FieldLineageGraph } from "@spl-validator/core";

function escHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function computeConnectedGraph(
  lineage: FieldLineageGraph,
  seedNodeIds: string[],
): { nodes: Set<string>; edges: Set<string> } {
  const visitedNodes = new Set<string>(seedNodeIds);
  const visitedEdges = new Set<string>();

  const upQueue = [...seedNodeIds];
  while (upQueue.length) {
    const cur = upQueue.shift()!;
    for (const e of lineage.edges) {
      if (e.toNodeId === cur) {
        visitedEdges.add(e.id);
        if (!visitedNodes.has(e.fromNodeId)) {
          visitedNodes.add(e.fromNodeId);
          upQueue.push(e.fromNodeId);
        }
      }
    }
  }

  const downQueue = [...seedNodeIds];
  while (downQueue.length) {
    const cur = downQueue.shift()!;
    for (const e of lineage.edges) {
      if (e.fromNodeId === cur) {
        visitedEdges.add(e.id);
        if (!visitedNodes.has(e.toNodeId)) {
          visitedNodes.add(e.toNodeId);
          downQueue.push(e.toNodeId);
        }
      }
    }
  }

  return { nodes: visitedNodes, edges: visitedEdges };
}

export function renderProvenanceBar(
  bar: HTMLElement,
  lineage: FieldLineageGraph | undefined,
  focusedField: string | null,
  onSelectField: (field: string | null) => void,
): void {
  if (!lineage || !lineage.finalFields.length) {
    bar.innerHTML = `<div class="wb-trace-detail">No output fields resolved yet.</div>`;
    return;
  }

  const chips = lineage.finalFields
    .map(
      (f) =>
        `<button type="button" class="wb-chip" data-focus-field="${escHtml(f)}" aria-pressed="${focusedField === f}">${escHtml(f)}</button>`,
    )
    .join("");

  let traceHtml = `Click any field node or output chip to inspect its upstream root origins (${lineage.nodes.length} nodes / ${lineage.edges.length} edges).`;
  if (focusedField) {
    const origin = lineage.outputOrigins[focusedField];
    if (origin) {
      const roots = origin.rootFields.map((r) => `<code>${escHtml(r)}</code>`).join(", ") || "—";
      const ext = origin.externalSources.length
        ? ` · External: ${origin.externalSources.map((x) => `<code>${escHtml(x)}</code>`).join(", ")}`
        : "";
      const chain = origin.steps
        .map((s) => `${s.command}:${s.action}${s.detail ? `(${s.detail})` : ""}`)
        .join(" → ");
      traceHtml =
        `<strong>${escHtml(focusedField)}</strong> ← roots: ${roots}${ext}` +
        (chain ? ` · <span>${escHtml(chain)}</span>` : "");
    } else {
      traceHtml = `Focused field: <strong>${escHtml(focusedField)}</strong> (intermediate or dropped field).`;
    }
  }

  bar.innerHTML =
    `<div class="wb-chip-row"><span class="wb-label">Outputs</span>${chips}${focusedField ? `<button type="button" class="wb-btn" data-action="clear-focus">Clear</button>` : ""}</div>` +
    `<div class="wb-trace-detail">${traceHtml}</div>`;

  bar.querySelectorAll<HTMLButtonElement>("[data-focus-field]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const f = btn.dataset.focusField ?? null;
      onSelectField(focusedField === f ? null : f);
    });
  });
  bar.querySelector('[data-action="clear-focus"]')?.addEventListener("click", () => onSelectField(null));
}
