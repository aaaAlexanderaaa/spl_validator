// Role: Search Bar discovery query generator, smart TSV/CSV/JSONL paste importer, and persistent Index × Sourcetype field CRUD editor.
import {
  buildDiscoveryQueries,
  parseCsvHeader,
  parseIndexFieldsPaste,
  parseLimitsImport,
  parseMacrosImport,
} from "@spl-validator/core";
import type { IndexSchemaRecord, Locale } from "@spl-validator/core";
import type { PersistedWorkbenchState } from "./storage.js";

function escHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

export interface ContextPanelOptions {
  locale: Locale;
  state: PersistedWorkbenchState;
  onUpdateState: (next: PersistedWorkbenchState, toast?: string) => void;
}

export function renderContextPanel(container: HTMLElement, options: ContextPanelOptions): void {
  const isZh = options.locale === "zh-CN";
  let targetIndex = "main";
  let targetSourcetype = "*";
  let activeQueryId = "";
  let statusMsg = "";

  const draw = () => {
    const queries = buildDiscoveryQueries(targetIndex, targetSourcetype);
    const activeQ = queries.find((q) => q.id === activeQueryId) ?? queries[0]!;
    activeQueryId = activeQ.id;
    const catalog = options.state.indexCatalog;
    const lookupNames = Object.keys(options.state.lookups);

    container.innerHTML =
      `<div class="ctx-wrap">` +
      `<div class="ctx-top-bar">` +
      `<div class="wb-label">${isZh ? "步骤 1：在 Splunk Search Bar 运行发现语句并复制结果" : "Step 1: Run Discovery Query in Splunk Search Bar"}</div>` +
      `<div class="wb-controls">` +
      `<button type="button" class="wb-btn" data-action="export-env">${isZh ? "导出环境 JSON" : "Export JSON"}</button>` +
      `<label class="wb-btn" style="cursor:pointer">${isZh ? "导入环境 JSON" : "Import JSON"}<input type="file" accept=".json" data-role="import-env-file" hidden /></label>` +
      `</div>` +
      `</div>` +
      `<div class="ctx-inline-form">` +
      `<label class="ctx-field"><span>Index</span><input type="text" class="wb-input" data-role="disc-index" value="${escHtml(targetIndex)}" placeholder="main" /></label>` +
      `<label class="ctx-field"><span>Sourcetype</span><input type="text" class="wb-input" data-role="disc-st" value="${escHtml(targetSourcetype)}" placeholder="*" /></label>` +
      `</div>` +
      `<div class="wb-chip-row">` +
      queries
        .map(
          (q) =>
            `<button type="button" class="wb-chip" data-pick-q="${escHtml(q.id)}" aria-pressed="${q.id === activeQ.id}">${escHtml(isZh ? q.titleZh : q.titleEn)}</button>`,
        )
        .join("") +
      `</div>` +
      `<div class="ctx-query-card">` +
      `<div class="ctx-query-head"><strong>${escHtml(isZh ? activeQ.titleZh : activeQ.titleEn)}</strong>` +
      `<button type="button" class="wb-btn wb-btn--primary" data-copy-q="${activeQ.id}">${isZh ? "复制语句" : "Copy SPL"}</button></div>` +
      `<div class="ctx-query-desc">${escHtml(isZh ? activeQ.purposeZh : activeQ.purposeEn)}</div>` +
      `<pre class="ctx-query-pre">${escHtml(activeQ.spl)}</pre>` +
      `</div>` +
      `<div class="wb-split">` +
      `<div>` +
      `<div class="wb-editor-bar"><span class="wb-label">${isZh ? "步骤 2：粘贴 Splunk 输出结果自动导入" : "Step 2: Paste Splunk Output (TSV / CSV / JSONL / .conf)"}</span>` +
      (statusMsg ? `<span class="wb-pos" style="color:var(--spl-ok)">${escHtml(statusMsg)}</span>` : "") +
      `</div>` +
      `<textarea class="wb-textarea" data-role="paste-box" style="min-height:118px" placeholder="${escHtml(
        isZh
          ? "粘贴 fieldsummary / walklex 表格结果（TSV/CSV/JSON），或 rest 导出的 macros / limits JSON 行，或原始 macros.conf…"
          : "Paste fieldsummary/walklex TSV/CSV/JSON, REST tojson macro/limits lines, or raw macros.conf…",
      )}"></textarea>` +
      `<div class="wb-controls" style="margin-top:8px">` +
      `<button type="button" class="wb-btn wb-btn--primary" data-action="import-fields">${isZh ? "导入为索引字段" : "Import as Index Fields"}</button>` +
      `<button type="button" class="wb-btn" data-action="import-macros">${isZh ? "导入到 local/macros.conf" : "Import to local/macros.conf"}</button>` +
      `<button type="button" class="wb-btn" data-action="import-limits">${isZh ? "导入到 local/limits.conf" : "Import to local/limits.conf"}</button>` +
      `</div>` +
      `<div class="wb-dropzone" data-role="csv-drop" style="margin-top:12px">${
        isZh
          ? `拖放 Lookup CSV 文件到此处解析表头（已载入 ${lookupNames.length} 张表${lookupNames.length ? "：" + lookupNames.join(", ") : ""}）`
          : `Drop lookup .csv files here (${lookupNames.length} loaded)`
      }</div>` +
      `</div>` +
      `<div>` +
      `<div class="wb-editor-bar"><span class="wb-label">${isZh ? `已保存的 Index × Sourcetype 字段目录（${catalog.length} 组 · 自动本地保存）` : `Saved Index × Sourcetype Catalog (${catalog.length})`}</span>` +
      `<button type="button" class="wb-btn" data-action="add-index-rec">${isZh ? "+ 新增索引记录" : "+ Add Index"}</button></div>` +
      `<div class="ctx-catalog-list">` +
      (catalog.length
        ? catalog
            .map(
              (rec, rIdx) =>
                `<div class="ctx-cat-card" data-rec-idx="${rIdx}">` +
                `<div class="ctx-query-head">` +
                `<span><code>index=${escHtml(rec.index)}</code> · <code>sourcetype=${escHtml(rec.sourcetype)}</code> <span class="wb-pos">(${rec.fields.length})</span></span>` +
                `<button type="button" class="wb-btn" data-del-rec="${rIdx}">${isZh ? "删除" : "Delete"}</button>` +
                `</div>` +
                `<div class="wb-chip-row" style="margin-top:6px">` +
                rec.fields
                  .slice(0, 40)
                  .map(
                    (f) =>
                      `<span class="ctx-field-pill">${escHtml(f.name)}<button type="button" class="ctx-pill-x" data-rm-field="${rIdx}::${escHtml(f.name)}" aria-label="Remove ${escHtml(f.name)}">×</button></span>`,
                  )
                  .join("") +
                (rec.fields.length > 40 ? `<span class="wb-pos">+${rec.fields.length - 40}…</span>` : "") +
                `</div>` +
                `<div class="ctx-add-field-row">` +
                `<input type="text" class="wb-input" data-add-field-input="${rIdx}" placeholder="${isZh ? "输入字段名（逗号分隔可批量添加）" : "Field name(s), comma separated"}" />` +
                `<button type="button" class="wb-btn" data-add-field-btn="${rIdx}">${isZh ? "添加字段" : "Add"}</button>` +
                `</div>` +
                `</div>`,
            )
            .join("")
        : `<div class="wb-empty">${isZh ? "尚未保存索引字段。运行上方步骤 1 的 fieldsummary 语句后，将结果粘贴到左侧即可。" : "No index schemas saved yet. Paste fieldsummary output on the left or add one manually."}</div>`) +
      `</div>` +
      `</div>` +
      `</div>` +
      `</div>`;

    // Wire inputs for discovery query parameters
    container.querySelector<HTMLInputElement>('[data-role="disc-index"]')?.addEventListener("change", (e) => {
      targetIndex = (e.target as HTMLInputElement).value.trim() || "main";
      draw();
    });
    container.querySelector<HTMLInputElement>('[data-role="disc-st"]')?.addEventListener("change", (e) => {
      targetSourcetype = (e.target as HTMLInputElement).value.trim() || "*";
      draw();
    });

    // Switch active discovery query tab
    container.querySelectorAll<HTMLButtonElement>("[data-pick-q]").forEach((btn) => {
      btn.addEventListener("click", () => {
        activeQueryId = btn.dataset.pickQ ?? "";
        draw();
      });
    });

    // Copy discovery queries
    container.querySelectorAll<HTMLButtonElement>("[data-copy-q]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const q = queries.find((x) => x.id === btn.dataset.copyQ);
        if (!q) return;
        try {
          await navigator.clipboard.writeText(q.spl);
          btn.textContent = isZh ? "已复制" : "Copied";
          setTimeout(() => {
            btn.textContent = isZh ? "复制语句" : "Copy SPL";
          }, 1200);
        } catch {
          statusMsg = isZh ? "浏览器禁止剪贴板写入，请手动选中复制。" : "Clipboard unavailable; copy manually.";
          draw();
        }
      });
    });

    const pasteBox = container.querySelector<HTMLTextAreaElement>('[data-role="paste-box"]');

    container.querySelector('[data-action="import-fields"]')?.addEventListener("click", () => {
      const raw = pasteBox?.value ?? "";
      if (!raw.trim()) return;
      const incoming = parseIndexFieldsPaste(raw, targetIndex, targetSourcetype);
      if (!incoming.length) return;
      const merged = mergeCatalogRecords(options.state.indexCatalog, incoming);
      const addedFields = incoming.reduce((a, r) => a + r.fields.length, 0);
      statusMsg = isZh
        ? `已导入 ${incoming.length} 组索引记录（共 ${addedFields} 个字段）`
        : `Imported ${incoming.length} index record(s) (${addedFields} fields)`;
      options.onUpdateState({ ...options.state, indexCatalog: merged }, statusMsg);
    });

    container.querySelector('[data-action="import-macros"]')?.addEventListener("click", () => {
      const raw = pasteBox?.value ?? "";
      if (!raw.trim()) return;
      const parsed = parseMacrosImport(raw);
      const count = Object.keys(parsed.macros).length;
      if (!count) return;
      const prev = options.state.confLayers.macrosLocal.trim();
      const nextMacros = prev ? `${prev}\n\n${parsed.confText}` : parsed.confText;
      statusMsg = isZh ? `已导入 ${count} 个宏到 local/macros.conf` : `Imported ${count} macros into local/macros.conf`;
      options.onUpdateState(
        { ...options.state, confLayers: { ...options.state.confLayers, macrosLocal: nextMacros } },
        statusMsg,
      );
    });

    container.querySelector('[data-action="import-limits"]')?.addEventListener("click", () => {
      const raw = pasteBox?.value ?? "";
      if (!raw.trim()) return;
      const ini = parseLimitsImport(raw);
      if (!ini) return;
      statusMsg = isZh ? "已写入 local/limits.conf 覆盖层" : "Updated local/limits.conf overrides";
      options.onUpdateState(
        { ...options.state, confLayers: { ...options.state.confLayers, limitsLocal: ini } },
        statusMsg,
      );
    });

    container.querySelector('[data-action="add-index-rec"]')?.addEventListener("click", () => {
      const nextRec: IndexSchemaRecord = {
        id: `${targetIndex}::${targetSourcetype}`,
        index: targetIndex,
        sourcetype: targetSourcetype,
        updatedAt: new Date().toISOString(),
        fields: [{ name: "host", provenance: "manual" }],
      };
      const merged = mergeCatalogRecords(options.state.indexCatalog, [nextRec]);
      options.onUpdateState({ ...options.state, indexCatalog: merged });
    });

    container.querySelectorAll<HTMLButtonElement>("[data-del-rec]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const idx = Number(btn.dataset.delRec);
        const nextCat = options.state.indexCatalog.filter((_, i) => i !== idx);
        options.onUpdateState({ ...options.state, indexCatalog: nextCat });
      });
    });

    container.querySelectorAll<HTMLButtonElement>("[data-rm-field]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const [rStr, fname] = (btn.dataset.rmField ?? "").split("::");
        const rIdx = Number(rStr);
        const nextCat = options.state.indexCatalog.map((rec, i) =>
          i === rIdx ? { ...rec, fields: rec.fields.filter((f) => f.name !== fname) } : rec,
        );
        options.onUpdateState({ ...options.state, indexCatalog: nextCat });
      });
    });

    container.querySelectorAll<HTMLButtonElement>("[data-add-field-btn]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const rIdx = Number(btn.dataset.addFieldBtn);
        const inp = container.querySelector<HTMLInputElement>(`[data-add-field-input="${rIdx}"]`);
        const names = (inp?.value ?? "")
          .split(/[,\s]+/)
          .map((s) => s.trim())
          .filter(Boolean);
        if (!names.length) return;
        const nextCat = options.state.indexCatalog.map((rec, i) => {
          if (i !== rIdx) return rec;
          const existing = new Set(rec.fields.map((f) => f.name));
          const added = names.filter((n) => !existing.has(n)).map((n) => ({ name: n, provenance: "manual" as const }));
          return { ...rec, fields: [...rec.fields, ...added].sort((a, b) => a.name.localeCompare(b.name)) };
        });
        options.onUpdateState({ ...options.state, indexCatalog: nextCat });
      });
    });

    // Export / Import full persisted environment JSON
    container.querySelector('[data-action="export-env"]')?.addEventListener("click", () => {
      if (typeof Blob === "undefined") return;
      const blob = new Blob([JSON.stringify(options.state, null, 2)], { type: "application/json;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "spl-workbench-environment.json";
      a.click();
      URL.revokeObjectURL(url);
    });

    container.querySelector<HTMLInputElement>('[data-role="import-env-file"]')?.addEventListener("change", async (e) => {
      const file = (e.target as HTMLInputElement).files?.[0];
      if (!file) return;
      try {
        const obj = JSON.parse(await file.text()) as Partial<PersistedWorkbenchState>;
        options.onUpdateState({
          version: 2,
          indexCatalog: Array.isArray(obj.indexCatalog) ? obj.indexCatalog : options.state.indexCatalog,
          confLayers: {
            limitsLocal: String(obj.confLayers?.limitsLocal ?? options.state.confLayers.limitsLocal),
            macrosLocal: String(obj.confLayers?.macrosLocal ?? options.state.confLayers.macrosLocal),
            propsLocal: String(obj.confLayers?.propsLocal ?? options.state.confLayers.propsLocal),
            commandsLocal: String(obj.confLayers?.commandsLocal ?? options.state.confLayers.commandsLocal),
          },
          lookups: obj.lookups && typeof obj.lookups === "object" ? obj.lookups : options.state.lookups,
        });
      } catch {
        statusMsg = isZh ? "JSON 文件格式无效" : "Invalid JSON file";
        draw();
      }
    });

    // Lookup CSV drag-and-drop
    const dz = container.querySelector<HTMLElement>('[data-role="csv-drop"]');
    if (dz) {
      dz.addEventListener("dragover", (e) => {
        e.preventDefault();
        dz.classList.add("is-over");
      });
      dz.addEventListener("dragleave", () => dz.classList.remove("is-over"));
      dz.addEventListener("drop", async (e) => {
        e.preventDefault();
        dz.classList.remove("is-over");
        const files = Array.from(e.dataTransfer?.files ?? []);
        const nextLookups = { ...options.state.lookups };
        for (const f of files) {
          if (!f.name.toLowerCase().endsWith(".csv")) continue;
          const schema = parseCsvHeader(await f.text(), f.name, f.name);
          nextLookups[f.name.toLowerCase().replace(/\.csv$/i, "")] = schema;
        }
        options.onUpdateState({ ...options.state, lookups: nextLookups });
      });
    }
  };

  draw();
}

function mergeCatalogRecords(
  existing: readonly IndexSchemaRecord[],
  incoming: readonly IndexSchemaRecord[],
): IndexSchemaRecord[] {
  const map = new Map<string, IndexSchemaRecord>();
  for (const r of existing) map.set(r.id, { ...r, fields: [...r.fields] });
  for (const inc of incoming) {
    const prev = map.get(inc.id);
    if (!prev) {
      map.set(inc.id, inc);
    } else {
      const fMap = new Map(prev.fields.map((f) => [f.name, f]));
      for (const f of inc.fields) fMap.set(f.name, f);
      map.set(inc.id, {
        ...prev,
        updatedAt: inc.updatedAt,
        fields: [...fMap.values()].sort((a, b) => a.name.localeCompare(b.name)),
      });
    }
  }
  return [...map.values()];
}
