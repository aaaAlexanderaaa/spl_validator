// Role: Diagnostics inspector and deterministic AutoFix unified diff preview panel.
import { applyFixes } from "@spl-validator/core";
import type { AutoFixEdit, ValidationResult } from "@spl-validator/core";

function escHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function renderDiagnosticsPanel(
  container: HTMLElement,
  spl: string,
  result: ValidationResult,
  onApplyFixedSpl: (fixedSpl: string) => void,
): void {
  const issues = [...result.errors, ...result.warnings];
  const fixes: AutoFixEdit[] = result.fixes ?? [];
  const safeFixes = fixes.filter((f) => f.safe);

  const issueCards = issues.length
    ? issues
        .map(
          (iss) =>
            `<div class="wb-issue" data-sev="${iss.severity}">` +
            `<div class="wb-issue-head"><span class="wb-code">${escHtml(iss.code)}</span><span class="wb-pos">L${iss.start.line}:${iss.start.column}</span></div>` +
            `<div>${escHtml(iss.message)}</div>` +
            (iss.suggestion ? `<div class="wb-sug">${escHtml(iss.suggestion)}</div>` : "") +
            `</div>`,
        )
        .join("")
    : `<div class="wb-empty">No diagnostics reported. Query passes all syntax, semantic, and lineage checks.</div>`;

  let diffSection = `<div class="wb-empty">No automatic rewrites suggested for this query.</div>`;
  if (fixes.length) {
    const preview = applyFixes(spl, fixes, { onlySafe: safeFixes.length > 0 });
    const diffRows = preview.diff
      .map((line) => {
        const prefix = line.kind === "add" ? "+ " : line.kind === "remove" ? "- " : "  ";
        return `<div class="wb-diff-line" data-kind="${line.kind}">${escHtml(prefix + line.text)}</div>`;
      })
      .join("");
    const fixItems = fixes
      .map(
        (f) =>
          `<div class="wb-issue" data-sev="${f.safe ? "ok" : "warning"}">` +
          `<div class="wb-issue-head"><span class="wb-code">${escHtml(f.ruleCode)} · ${escHtml(f.title)}</span><span class="wb-pos">${f.safe ? "safe" : "advisory"} · L${f.line}:${f.column}</span></div>` +
          `<div class="wb-sug">${escHtml(f.description)}</div>` +
          `</div>`,
      )
      .join("");

    diffSection =
      `<div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:8px">` +
      (safeFixes.length
        ? `<button type="button" class="wb-btn wb-btn--primary" data-action="apply-safe">Apply ${safeFixes.length} Safe Fix${safeFixes.length === 1 ? "" : "es"}</button>`
        : "") +
      `<button type="button" class="wb-btn" data-action="apply-all">Apply All (${fixes.length})</button>` +
      `</div>` +
      `<div class="wb-diff" role="region" aria-label="AutoFix diff preview">${diffRows}</div>` +
      `<div class="wb-issue-list" style="margin-top:8px">${fixItems}</div>`;
  }

  container.innerHTML =
    `<div class="wb-split">` +
    `<div><div class="wb-label" style="margin-bottom:6px">Diagnostics (${result.errors.length} err · ${result.warnings.length} warn)</div><div class="wb-issue-list">${issueCards}</div></div>` +
    `<div><div class="wb-label" style="margin-bottom:6px">AutoFix &amp; Rewrite Preview (${fixes.length})</div>${diffSection}</div>` +
    `</div>`;

  container.querySelector<HTMLButtonElement>('[data-action="apply-safe"]')?.addEventListener("click", () => {
    const out = applyFixes(spl, fixes, { onlySafe: true });
    onApplyFixedSpl(out.fixedSpl);
  });
  container.querySelector<HTMLButtonElement>('[data-action="apply-all"]')?.addEventListener("click", () => {
    const out = applyFixes(spl, fixes, { onlySafe: false });
    onApplyFixedSpl(out.fixedSpl);
  });
}
