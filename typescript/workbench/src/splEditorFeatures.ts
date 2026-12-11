// Role: CodeMirror 6 inline lint diagnostics (code-free Chinese/EN), hover docs/macro/lineage tooltips, and SPL autocomplete.
import type { Extension } from "@codemirror/state";
import { hoverTooltip } from "@codemirror/view";
import type { EditorView, Tooltip } from "@codemirror/view";
import { setDiagnostics } from "@codemirror/lint";
import type { Diagnostic } from "@codemirror/lint";
import { autocompletion } from "@codemirror/autocomplete";
import type { Completion, CompletionContext, CompletionResult } from "@codemirror/autocomplete";
import {
  applyFixes,
  DEFAULT_REGISTRY,
  groupDiagnosticsByRootCause,
} from "@spl-validator/core";
import type {
  IndexSchemaRecord,
  Locale,
  MacroDefinition,
  ValidationResult,
} from "@spl-validator/core";
import type { ReferenceCommandEntry, ReferenceFunctionEntry } from "./generated/referenceData.js";

export interface ReferenceLookup {
  getCommand: (name: string) => ReferenceCommandEntry | undefined;
  getFunction: (name: string) => ReferenceFunctionEntry | undefined;
  listCommands: () => readonly ReferenceCommandEntry[];
  listFunctions: () => readonly ReferenceFunctionEntry[];
}

export interface EditorIntelProvider {
  getLocale: () => Locale;
  getResult: () => ValidationResult;
  getMacros: () => Record<string, MacroDefinition>;
  getIndexCatalog: () => readonly IndexSchemaRecord[];
  getReferenceLookup: () => ReferenceLookup | null;
  onApplyFixedSpl: (fixedSpl: string) => void;
  onOpenConfMacros?: () => void;
}

function escHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/**
 * Push plain-language root-cause diagnostics AND performance optimizations directly into CodeMirror 6 wavy underlines.
 */
export function pushLintDiagnostics(view: EditorView, provider: EditorIntelProvider): void {
  const result = provider.getResult();
  const locale = provider.getLocale();
  const isZh = locale === "zh-CN";
  const docLen = view.state.doc.length;
  const groups = groupDiagnosticsByRootCause(result, locale);
  const fixes = result.fixes ?? [];
  const diags: Diagnostic[] = [];

  const docStr = view.state.doc.toString();
  // Keep warnings & optimization hints calm by anchoring to the command token / head span instead of carpeting whole multi-line expressions
  const clampSpan = (sOff: number, eOff: number, compactToToken: boolean): [number, number] => {
    const from = Math.max(0, Math.min(sOff, docLen));
    let to = Math.max(from, Math.min(Math.max(eOff, from + 1), docLen));
    if (compactToToken && to - from > 24) {
      const m = /^(`[^`\n]+`|[A-Za-z0-9_.*$|-]+)/.exec(docStr.slice(from, to));
      if (m && m[0].length >= 2) to = from + m[0].length;
      else to = Math.min(to, from + 18);
    }
    return [from, to];
  };

  for (const g of groups) {
    const r = g.root;
    const [from, to] = clampSpan(r.start.offset, r.end.offset, r.severity !== "error");
    const matchingFix = fixes.find((f) => f.startOffset <= to && f.endOffset >= from);
    const bodyText =
      `[${r.categoryLabel}] ${r.title}\n${r.problem}` +
      (r.suggestion ? `\n${isZh ? "建议：" : "Suggestion: "}${r.suggestion}` : "") +
      (g.derivedCount > 0 && g.rootCauseReason ? `\n${g.rootCauseReason}` : "");

    diags.push({
      from,
      to,
      severity: r.severity === "error" ? "error" : r.severity === "warning" ? "warning" : "info",
      message: bodyText,
      renderMessage: () => {
        const wrap = document.createElement("div");
        wrap.className = "cm-spl-lint-card";
        wrap.innerHTML =
          `<div class="cm-spl-lint-head"><span class="wb-cat-pill" data-sev="${r.severity}">${escHtml(r.categoryLabel)}</span><strong>${escHtml(r.title)}</strong></div>` +
          `<div class="cm-spl-lint-body">${escHtml(r.problem)}</div>` +
          (r.suggestion ? `<div class="cm-spl-lint-sug"><strong>${isZh ? "建议：" : "Tip: "}</strong>${escHtml(r.suggestion)}</div>` : "") +
          (g.derivedCount > 0 && g.rootCauseReason ? `<div class="cm-spl-lint-meta">${escHtml(g.rootCauseReason)}</div>` : "");
        return wrap;
      },
      ...(matchingFix
        ? {
            actions: [
              {
                name: isZh ? "一键修复" : "Apply Fix",
                apply(v) {
                  const out = applyFixes(v.state.doc.toString(), [matchingFix]);
                  provider.onApplyFixedSpl(out.fixedSpl);
                },
              },
            ],
          }
        : {}),
    });
  }

  // Add performance / efficiency optimizations as calm blue info underlines on the stage command token
  for (const opt of result.optimizations ?? []) {
    const [from, to] = clampSpan(opt.start.offset, opt.end.offset, true);
    const title = isZh ? opt.titleZh : opt.titleEn;
    const prob = isZh ? opt.problemZh : opt.problemEn;
    const sug = isZh ? opt.suggestionZh : opt.suggestionEn;
    const tag = isZh ? (opt.impact === "high" ? "高收益优化" : "性能建议") : "Performance";
    diags.push({
      from,
      to,
      severity: "info",
      message: `[${tag}] ${title}\n${prob}\n${sug}`,
      renderMessage: () => {
        const wrap = document.createElement("div");
        wrap.className = "cm-spl-lint-card";
        wrap.innerHTML =
          `<div class="cm-spl-lint-head"><span class="wb-cat-pill wb-cat-pill--perf" data-impact="${opt.impact}">${escHtml(tag)}</span><strong>${escHtml(title)}</strong></div>` +
          `<div class="cm-spl-lint-body">${escHtml(prob)}</div>` +
          `<div class="cm-spl-lint-sug"><strong>${isZh ? "优化做法：" : "Action: "}</strong>${escHtml(sug)}</div>`;
        return wrap;
      },
    });
  }

  view.dispatch(setDiagnostics(view.state, diags));
}

/**
 * Hover tooltip showing (1) expanded macro body, (2) Splunk 10.0 command/function reference, or (3) field lineage provenance.
 */
export function splHoverExtension(provider: EditorIntelProvider): Extension {
  return hoverTooltip((view, pos): Tooltip | null => {
    const isZh = provider.getLocale() === "zh-CN";
    const result = provider.getResult();
    const doc = view.state.doc;

    // 1. Check if hovering a backtick macro expansion span
    const macRec = result.macroExpansion?.expansions.find(
      (e) => e.depth === 0 && pos >= e.origStart && pos <= e.origEnd,
    );
    if (macRec) {
      return {
        pos: macRec.origStart,
        end: macRec.origEnd,
        above: false,
        create() {
          const dom = document.createElement("div");
          dom.className = "cm-spl-hover";
          const ok = macRec.status === "expanded";
          dom.innerHTML =
            `<div class="cm-spl-hover-head"><span class="wb-cat-pill" data-sev="${ok ? "ok" : "warning"}">${isZh ? "宏展开预览" : "Macro Expansion"}</span><code>${escHtml(macRec.rawCall)}</code></div>` +
            (ok
              ? `<pre class="cm-spl-hover-code">${escHtml(macRec.expandedText)}</pre>` +
                (macRec.source ? `<div class="cm-spl-lint-meta">${isZh ? "来源：" : "Source: "}${escHtml(macRec.source)}</div>` : "")
              : `<div class="cm-spl-lint-body">${isZh ? "当前尚未导入该宏定义，可在『环境与配置 → local/macros.conf』中补充。" : "Macro definition not loaded in macros.conf."}</div>` +
                (provider.onOpenConfMacros
                  ? `<button type="button" class="wb-btn" style="margin-top:6px" data-open-mac="1">${isZh ? "去配置宏定义 →" : "Edit macros.conf →"}</button>`
                  : ""));
          dom.querySelector('[data-open-mac="1"]')?.addEventListener("click", () => provider.onOpenConfMacros?.());
          return { dom };
        },
      };
    }

    // Extract identifier word under cursor
    const line = doc.lineAt(pos);
    const rel = pos - line.from;
    let start = rel;
    let end = rel;
    while (start > 0 && /[A-Za-z0-9_.:-]/.test(line.text[start - 1]!)) start -= 1;
    while (end < line.text.length && /[A-Za-z0-9_.:-]/.test(line.text[end]!)) end += 1;
    if (start === end) return null;
    const word = line.text.slice(start, end);
    const lower = word.toLowerCase();
    const afterChar = line.text[end] ?? "";
    const beforeSlice = line.text.slice(0, start).trimEnd();
    const isCmdPos = beforeSlice === "" || beforeSlice.endsWith("|") || beforeSlice.endsWith("[");
    const refLookup = provider.getReferenceLookup();

    // 2. Command documentation hover
    if (isCmdPos) {
      const refCmd = refLookup?.getCommand(lower);
      const regCmd = DEFAULT_REGISTRY.getCommand(lower);
      if (refCmd || regCmd) {
        return {
          pos: line.from + start,
          end: line.from + end,
          above: false,
          create() {
            const dom = document.createElement("div");
            dom.className = "cm-spl-hover";
            const typeLabel = refCmd?.type ?? regCmd?.type ?? "streaming";
            const desc = isZh
              ? refCmd?.summaryZh || refCmd?.shortdesc || ""
              : refCmd?.shortdesc || refCmd?.summaryZh || "";
            dom.innerHTML =
              `<div class="cm-spl-hover-head"><code>${escHtml(refCmd?.name ?? regCmd!.name)}</code><span class="wb-cat-pill">${escHtml(typeLabel)}</span>` +
              (refCmd?.docUrl ? `<a class="cm-spl-hover-link" href="${escHtml(refCmd.docUrl)}" target="_blank" rel="noopener noreferrer">${isZh ? "10.0 文档 ↗" : "Docs ↗"}</a>` : "") +
              `</div>` +
              (desc ? `<div class="cm-spl-lint-body">${escHtml(desc)}</div>` : "") +
              (refCmd?.syntax ? `<pre class="cm-spl-hover-code">${escHtml(refCmd.syntax.slice(0, 240))}</pre>` : "") +
              (refCmd?.example ? `<div class="cm-spl-lint-meta">${isZh ? "示例：" : "Ex: "}<code>${escHtml(refCmd.example.slice(0, 140))}</code></div>` : "");
            return { dom };
          },
        };
      }
    }

    // 3. Function documentation hover
    if (afterChar === "(" && DEFAULT_REGISTRY.isKnownFunction(lower)) {
      const fnDef = DEFAULT_REGISTRY.getFunction(lower);
      const refFn = refLookup?.getFunction(lower);
      return {
        pos: line.from + start,
        end: line.from + end,
        above: false,
        create() {
          const dom = document.createElement("div");
          dom.className = "cm-spl-hover";
          dom.innerHTML =
            `<div class="cm-spl-hover-head"><code>${escHtml(refFn?.syntax ?? fnDef?.syntax ?? `${word}(...)`)}</code><span class="wb-cat-pill">${escHtml(fnDef?.context ?? refFn?.scope ?? "eval")}</span>` +
            (refFn?.docUrl ? `<a class="cm-spl-hover-link" href="${escHtml(refFn.docUrl)}" target="_blank" rel="noopener noreferrer">${isZh ? "函数手册 ↗" : "Docs ↗"}</a>` : "") +
            `</div>`;
          return { dom };
        },
      };
    }

    // 4. Field provenance hover from lineage graph
    const origin = result.lineage?.outputOrigins[word];
    if (origin) {
      return {
        pos: line.from + start,
        end: line.from + end,
        above: false,
        create() {
          const dom = document.createElement("div");
          dom.className = "cm-spl-hover";
          const roots = origin.rootFields.join(", ") || "—";
          const chain = origin.steps.map((s) => `${s.command}(${s.action})`).join(" → ");
          dom.innerHTML =
            `<div class="cm-spl-hover-head"><span class="wb-cat-pill wb-cat-pill--perf">${isZh ? "字段血缘" : "Field Lineage"}</span><code>${escHtml(word)}</code></div>` +
            `<div class="cm-spl-lint-body">${isZh ? "上游根源字段：" : "Root fields: "}<code>${escHtml(roots)}</code></div>` +
            (chain ? `<div class="cm-spl-lint-meta">${escHtml(chain)}</div>` : "");
          return { dom };
        },
      };
    }

    return null;
  });
}

/**
 * Context-aware SPL autocomplete offering official 10.0 commands, functions, loaded Index fields, and macros.
 */
export function splAutocompleteExtension(provider: EditorIntelProvider): Extension {
  return autocompletion({
    override: [
      (ctx: CompletionContext): CompletionResult | null => {
        const word = ctx.matchBefore(/[`$A-Za-z_][A-Za-z0-9_.:-]*/);
        if (!word && !ctx.explicit) return null;
        const from = word ? word.from : ctx.pos;
        const text = word ? word.text : "";
        const line = ctx.state.doc.lineAt(ctx.pos);
        const before = line.text.slice(0, from - line.from).trimEnd();
        const isCmdPos = before === "" || before.endsWith("|") || before.endsWith("[");
        const isMacroStart = text.startsWith("`");
        const options: Completion[] = [];
        const refLookup = provider.getReferenceLookup();

        if (isMacroStart) {
          for (const def of Object.values(provider.getMacros())) {
            const call = def.args.length ? `\`${def.name}(${def.args.join(", ")})\`` : `\`${def.name}\``;
            options.push({ label: call, type: "constant", detail: def.definition.slice(0, 48) });
          }
          return options.length ? { from, options } : null;
        }

        if (isCmdPos) {
          const refCmds = refLookup?.listCommands();
          if (refCmds?.length) {
            for (const c of refCmds) {
              options.push({
                label: c.name,
                type: "keyword",
                detail: c.summaryZh || c.type,
              });
            }
          } else {
            for (const cmd of Object.values(DEFAULT_REGISTRY.commands)) {
              options.push({ label: cmd.name, type: "keyword", detail: cmd.type });
            }
          }
          return { from, options };
        }

        // Fields from loaded Index Catalog + pipeline lineage
        const fieldSet = new Set<string>();
        for (const rec of provider.getIndexCatalog()) {
          for (const f of rec.fields) fieldSet.add(f.name);
        }
        for (const f of provider.getResult().lineage?.finalFields ?? []) fieldSet.add(f);
        for (const f of fieldSet) {
          options.push({ label: f, type: "property", detail: "field" });
        }

        // Functions from registry
        const refFns = refLookup?.listFunctions();
        if (refFns?.length) {
          for (const fn of refFns) {
            options.push({ label: `${fn.name}()`, apply: `${fn.name}(`, type: "function", detail: fn.syntax });
          }
        } else {
          for (const fn of Object.values(DEFAULT_REGISTRY.functions)) {
            options.push({ label: `${fn.name}()`, apply: `${fn.name}(`, type: "function", detail: fn.syntax });
          }
        }

        return options.length ? { from, options } : null;
      },
    ],
  });
}
