// Role: Side-by-side synchronized macro expansion view linking original backtick calls to expanded SPL spans.
import type { MacroExpansionRecord, MacroExpansionResult } from "@spl-validator/core";

function escHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function buildHighlightedOriginal(originalSpl: string, topRecords: MacroExpansionRecord[]): string {
  const sorted = [...topRecords].sort((a, b) => a.origStart - b.origStart);
  let out = "";
  let cursor = 0;
  for (const rec of sorted) {
    if (rec.origStart < cursor) continue;
    out += escHtml(originalSpl.slice(cursor, rec.origStart));
    const tip = `${rec.macroName}(${rec.args.join(", ")}) · ${rec.status}`;
    out += `<span class="wb-mac-span" tabindex="0" data-mac-id="${escHtml(rec.id)}" data-status="${rec.status}" title="${escHtml(tip)}">${escHtml(originalSpl.slice(rec.origStart, rec.origEnd))}</span>`;
    cursor = rec.origEnd;
  }
  out += escHtml(originalSpl.slice(cursor));
  return out;
}

function buildHighlightedExpanded(expandedSpl: string, topRecords: MacroExpansionRecord[]): string {
  const sorted = [...topRecords].sort((a, b) => a.expandedStart - b.expandedStart);
  let out = "";
  let cursor = 0;
  for (const rec of sorted) {
    if (rec.expandedStart < cursor) continue;
    out += escHtml(expandedSpl.slice(cursor, rec.expandedStart));
    const tip = `Expanded from ${rec.rawCall}`;
    out += `<span class="wb-mac-span" tabindex="0" data-mac-id="${escHtml(rec.id)}" data-status="${rec.status}" title="${escHtml(tip)}">${escHtml(expandedSpl.slice(rec.expandedStart, rec.expandedEnd))}</span>`;
    cursor = rec.expandedEnd;
  }
  out += escHtml(expandedSpl.slice(cursor));
  return out;
}

export function renderMacroDiffPanel(container: HTMLElement, expansion?: MacroExpansionResult): void {
  if (!expansion || !expansion.expansions.length) {
    container.innerHTML = `<div class="wb-empty">No backtick macros found in this query. Paste a query using <code>\`macro_name\`</code> and load a <code>macros.conf</code> in the Context tab to preview synchronized expansion.</div>`;
    return;
  }

  const topRecords = expansion.expansions.filter((e) => e.depth === 0);
  const origHtml = buildHighlightedOriginal(expansion.originalSpl, topRecords);
  const expHtml = buildHighlightedExpanded(expansion.expandedSpl, topRecords);

  const listItems = expansion.expansions
    .map(
      (rec) =>
        `<div class="wb-issue" data-sev="${rec.status === "expanded" ? "ok" : "warning"}" data-mac-id="${escHtml(rec.id)}">` +
        `<div class="wb-issue-head"><span class="wb-code">${escHtml(rec.rawCall)}</span><span class="wb-pos">depth ${rec.depth} · ${rec.status}</span></div>` +
        `<div class="wb-sug">${rec.definition ? `<code>${escHtml(rec.definition)}</code>` : "No definition loaded in ProjectContext."}</div>` +
        `</div>`,
    )
    .join("");

  container.innerHTML =
    `<div class="wb-split">` +
    `<div><div class="wb-label" style="margin-bottom:6px">Original SPL</div><div class="wb-code-box" data-pane="orig">${origHtml}</div></div>` +
    `<div><div class="wb-label" style="margin-bottom:6px">Expanded SPL (${expansion.didExpand ? "expanded" : "unexpanded"})</div><div class="wb-code-box" data-pane="exp">${expHtml}</div></div>` +
    `</div>` +
    `<div style="padding:0 12px 12px"><div class="wb-label" style="margin-bottom:6px">Expansion Trace (${expansion.expansions.length})</div><div class="wb-issue-list">${listItems}</div></div>`;

  // Wire bidirectional hover/focus sync across original & expanded spans
  const setActive = (macId: string | null) => {
    container.querySelectorAll<HTMLElement>("[data-mac-id]").forEach((el) => {
      el.classList.toggle("is-active", macId !== null && el.dataset.macId === macId);
    });
  };
  container.querySelectorAll<HTMLElement>("[data-mac-id]").forEach((el) => {
    const id = el.dataset.macId ?? null;
    el.addEventListener("mouseenter", () => setActive(id));
    el.addEventListener("mouseleave", () => setActive(null));
    el.addEventListener("focus", () => setActive(id));
    el.addEventListener("blur", () => setActive(null));
  });
}
