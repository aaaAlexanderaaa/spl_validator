// Role: Browser-local ProjectContext loader for macros.conf, lookup CSV headers, and inline macro editing (zero network).
import { parseCsvHeader, parseMacrosConf, mergeProjectContexts } from "@spl-validator/core";
import type { ProjectContext } from "@spl-validator/core";

function escHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function renderContextPanel(
  container: HTMLElement,
  context: ProjectContext,
  rawMacrosConf: string,
  onContextUpdate: (next: ProjectContext, nextRawMacros: string) => void,
): void {
  const macroCount = Object.keys(context.macros ?? {}).length;
  const lookupList = Object.values(context.lookups ?? {});

  const lookupSummary = lookupList.length
    ? lookupList
        .map(
          (l) =>
            `<div class="wb-issue"><div class="wb-issue-head"><span class="wb-code">${escHtml(l.name)}</span><span class="wb-pos">${l.fields.length} cols</span></div><div class="wb-sug">${escHtml(l.fields.join(", "))}</div></div>`,
        )
        .join("")
    : `<div class="wb-empty">No CSV lookup headers loaded. Drop a <code>.csv</code> file to validate lookup columns locally (only the header row is read).</div>`;

  container.innerHTML =
    `<div class="wb-split">` +
    `<div>` +
    `<div class="wb-editor-bar"><span class="wb-label">macros.conf (${macroCount} loaded)</span><label class="wb-btn" style="display:inline-block">Upload macros.conf<input type="file" accept=".conf,.txt" data-upload="macros" hidden /></label></div>` +
    `<textarea class="wb-textarea" data-input="macros-conf" aria-label="macros.conf definitions" placeholder="[sysmon]\ndefinition = index=windows sourcetype=sysmon">${escHtml(rawMacrosConf)}</textarea>` +
    `</div>` +
    `<div>` +
    `<div class="wb-editor-bar"><span class="wb-label">Lookup CSV Headers (${lookupList.length})</span><label class="wb-btn" style="display:inline-block">Upload CSV<input type="file" accept=".csv" multiple data-upload="csv" hidden /></label></div>` +
    `<div class="wb-dropzone" data-dropzone>Drop <code>macros.conf</code> or lookup <code>.csv</code> files here (processed strictly locally in browser)</div>` +
    `<div class="wb-issue-list" style="margin-top:8px">${lookupSummary}</div>` +
    `</div>` +
    `</div>`;

  const textarea = container.querySelector<HTMLTextAreaElement>('[data-input="macros-conf"]');
  let debounceTimer: number | undefined;
  textarea?.addEventListener("input", () => {
    const val = textarea.value;
    window.clearTimeout(debounceTimer);
    debounceTimer = window.setTimeout(() => {
      const parsed = parseMacrosConf(val, "inline:macros.conf");
      onContextUpdate({ ...context, macros: parsed }, val);
    }, 180);
  });

  const handleFiles = async (files: FileList | null) => {
    if (!files || !files.length) return;
    let nextCtx = { ...context };
    let nextRaw = rawMacrosConf;
    for (const file of Array.from(files)) {
      if (file.name.toLowerCase().endsWith(".csv")) {
        // Read only first 16 KB slice for header extraction
        const headText = await file.slice(0, 16384).text();
        const schema = parseCsvHeader(headText, file.name, file.name);
        nextCtx = mergeProjectContexts(nextCtx, { lookups: { [schema.name]: schema } });
      } else {
        const text = await file.text();
        nextRaw = nextRaw ? `${nextRaw.trimEnd()}\n\n${text}` : text;
        nextCtx = { ...nextCtx, macros: parseMacrosConf(nextRaw, file.name) };
      }
    }
    onContextUpdate(nextCtx, nextRaw);
  };

  container.querySelector<HTMLInputElement>('[data-upload="macros"]')?.addEventListener("change", (e) => {
    void handleFiles((e.target as HTMLInputElement).files);
  });
  container.querySelector<HTMLInputElement>('[data-upload="csv"]')?.addEventListener("change", (e) => {
    void handleFiles((e.target as HTMLInputElement).files);
  });

  const dropzone = container.querySelector<HTMLElement>("[data-dropzone]");
  dropzone?.addEventListener("dragover", (e) => {
    e.preventDefault();
    dropzone.classList.add("is-over");
  });
  dropzone?.addEventListener("dragleave", () => dropzone.classList.remove("is-over"));
  dropzone?.addEventListener("drop", (e) => {
    e.preventDefault();
    dropzone.classList.remove("is-over");
    void handleFiles(e.dataTransfer?.files ?? null);
  });
}
