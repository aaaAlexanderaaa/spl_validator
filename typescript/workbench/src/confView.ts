// Role: Official Splunk default/*.conf (read-only baseline) + local/*.conf (editable override) layering manager.
import {
  DEFAULT_PROFILE,
  getDefaultCommandsConfText,
  getDefaultLimitsConfText,
  getDefaultPropsConfText,
} from "@spl-validator/core";
import type { ConfOverrideEntry, Locale } from "@spl-validator/core";
import type { PersistedWorkbenchState } from "./storage.js";

function escHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

type ConfFileKey = "limits" | "macros" | "props" | "commands";

export interface ConfPanelOptions {
  locale: Locale;
  state: PersistedWorkbenchState;
  baselineMacrosText: string;
  activeOverrides: readonly ConfOverrideEntry[];
  onUpdateConf: (key: ConfFileKey, nextLocalText: string) => void;
}

export function renderConfPanel(container: HTMLElement, options: ConfPanelOptions): void {
  const isZh = options.locale === "zh-CN";
  let activeFile: ConfFileKey = "limits";

  const fileDefs: Record<
    ConfFileKey,
    { label: string; defaultText: string; localText: () => string; placeholderZh: string; placeholderEn: string }
  > = {
    limits: {
      label: "limits.conf",
      defaultText: getDefaultLimitsConfText(),
      localText: () => options.state.confLayers.limitsLocal,
      placeholderZh: "[join]\nsubsearch_maxout = 100000\n\n[mvexpand]\nmax_mem_usage_mb = 1024",
      placeholderEn: "[join]\nsubsearch_maxout = 100000\n\n[mvexpand]\nmax_mem_usage_mb = 1024",
    },
    macros: {
      label: "macros.conf",
      defaultText:
        options.baselineMacrosText.trim() ||
        "# default/macros.conf (由当前载入的案例或项目提供；下方/右侧 local/macros.conf 具有更高优先级)\n",
      localText: () => options.state.confLayers.macrosLocal,
      placeholderZh: "[my_index]\ndefinition = index=prod sourcetype=access_combined\n\n[fmt_time(1)]\nargs = f\ndefinition = eval $f$=strftime($f$, \"%F %T\")",
      placeholderEn: "[my_index]\ndefinition = index=prod sourcetype=access_combined",
    },
    props: {
      label: "props.conf",
      defaultText: getDefaultPropsConfText(),
      localText: () => options.state.confLayers.propsLocal,
      placeholderZh: "[access_combined]\nEXTRACT-req = uri=(?<req_path>\\S+)\nEVAL-is_err = if(status>=500,1,0)\nFIELDALIAS-ip = clientip AS src_ip",
      placeholderEn: "[access_combined]\nEXTRACT-req = uri=(?<req_path>\\S+)\nEVAL-is_err = if(status>=500,1,0)",
    },
    commands: {
      label: "commands.conf",
      defaultText: getDefaultCommandsConfText(),
      localText: () => options.state.confLayers.commandsLocal,
      placeholderZh: "[my_custom_enrich]\ngenerating = false\nstreaming = true",
      placeholderEn: "[my_custom_enrich]\ngenerating = false\nstreaming = true",
    },
  };

  const draw = () => {
    const cur = fileDefs[activeFile];
    const fileOverrides = options.activeOverrides.filter((o) => o.file === cur.label);

    container.innerHTML =
      `<div class="ctx-wrap">` +
      `<div class="ctx-top-bar">` +
      `<div class="wb-tabs" role="tablist">` +
      (Object.keys(fileDefs) as ConfFileKey[])
        .map((k) => {
          const ovCount = options.activeOverrides.filter((o) => o.file === fileDefs[k].label).length;
          const badge = ovCount ? ` (${ovCount})` : "";
          return `<button type="button" class="wb-tab" data-conf-tab="${k}" aria-selected="${k === activeFile}">${escHtml(fileDefs[k].label + badge)}</button>`;
        })
        .join("") +
      `</div>` +
      `<div class="wb-controls">` +
      `<span class="wb-pos">${
        isZh
          ? `Splunk 原生双层合并：local/${cur.label} 按 stanza + key 覆盖 default/${cur.label}`
          : `Splunk INI precedence: local/${cur.label} overrides default/${cur.label} per stanza + key`
      }</span>` +
      `<button type="button" class="wb-btn" data-action="reset-local">${isZh ? "清空当前 local 覆盖" : "Reset local"}</button>` +
      `</div>` +
      `</div>` +
      (fileOverrides.length
        ? `<div class="conf-diff-bar">` +
          `<span class="wb-label">${isZh ? `已生效覆盖（${fileOverrides.length}）` : `Active overrides (${fileOverrides.length})`}</span>` +
          `<div class="wb-chip-row">` +
          fileOverrides
            .slice(0, 12)
            .map(
              (o) =>
                `<span class="conf-ov-pill">[${escHtml(o.stanza)}] ${escHtml(o.key)}: ${
                  o.defaultValue !== undefined ? `${escHtml(o.defaultValue)} → ` : ""
                }<strong>${escHtml(o.overrideValue)}</strong></span>`,
            )
            .join("") +
          `</div></div>`
        : "") +
      `<div class="wb-split">` +
      `<div>` +
      `<div class="wb-editor-bar"><span class="wb-label">${isZh ? `default/${cur.label}（经典 SPL ${DEFAULT_PROFILE} 只读基线）` : `default/${cur.label} (Read-only classic SPL ${DEFAULT_PROFILE} baseline)`}</span></div>` +
      `<pre class="wb-code-box conf-readonly">${escHtml(cur.defaultText)}</pre>` +
      `</div>` +
      `<div>` +
      `<div class="wb-editor-bar"><span class="wb-label">${isZh ? `local/${cur.label}（本地覆盖 · 实时生效）` : `local/${cur.label} (Editable override · live)`}</span></div>` +
      `<textarea class="wb-textarea" data-role="conf-local" spellcheck="false" style="min-height:220px" placeholder="${escHtml(isZh ? cur.placeholderZh : cur.placeholderEn)}">${escHtml(cur.localText())}</textarea>` +
      `</div>` +
      `</div>` +
      `</div>`;

    container.querySelectorAll<HTMLButtonElement>("[data-conf-tab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        activeFile = btn.dataset.confTab as ConfFileKey;
        draw();
      });
    });

    const ta = container.querySelector<HTMLTextAreaElement>('[data-role="conf-local"]');
    let timer: number | undefined;
    ta?.addEventListener("input", () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        options.onUpdateConf(activeFile, ta.value);
      }, 220);
    });

    container.querySelector('[data-action="reset-local"]')?.addEventListener("click", () => {
      options.onUpdateConf(activeFile, "");
    });
  };

  draw();
}
