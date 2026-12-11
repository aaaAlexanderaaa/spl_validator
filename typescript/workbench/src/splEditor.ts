// Role: Shadow-DOM-native CodeMirror 6 SPL editor wrapper with daylight theme, inline lint, hover intelligence, and cursor sync.
import { Compartment, EditorState } from "@codemirror/state";
import {
  drawSelection,
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
  placeholder,
} from "@codemirror/view";
import { bracketMatching, indentOnInput } from "@codemirror/language";
import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import { lintGutter } from "@codemirror/lint";
import { completionKeymap } from "@codemirror/autocomplete";
import { splSyntaxExtension } from "./splLanguage.js";
import {
  pushLintDiagnostics,
  splAutocompleteExtension,
  splHoverExtension,
} from "./splEditorFeatures.js";
import type { EditorIntelProvider } from "./splEditorFeatures.js";

export interface SplCodeEditorOptions {
  parent: HTMLElement;
  root?: Document | ShadowRoot;
  initialValue: string;
  placeholderText?: string;
  readOnly?: boolean;
  provider: EditorIntelProvider;
  onChange: (value: string) => void;
  onCursorLine?: (lineNumber: number) => void;
}

const daylightEditorTheme = EditorView.theme({
  "&": {
    height: "100%",
    backgroundColor: "#ffffff",
    color: "#0f172a",
    fontSize: "13px",
    fontFamily: '"SF Mono", ui-monospace, "JetBrains Mono", Menlo, Consolas, monospace',
  },
  ".cm-scroller": {
    overflow: "auto",
    lineHeight: "1.65",
    fontFamily: "inherit",
    paddingTop: "8px",
    paddingBottom: "16px",
  },
  ".cm-content": {
    caretColor: "#0071e3",
    paddingRight: "16px",
  },
  ".cm-gutters": {
    backgroundColor: "#ffffff",
    color: "#94a3b8",
    borderRight: "1px solid #eef2f6",
    paddingLeft: "6px",
    paddingRight: "4px",
    userSelect: "none",
  },
  ".cm-lineNumbers .cm-gutterElement": {
    minWidth: "28px",
    fontSize: "11.5px",
    fontVariantNumeric: "tabular-nums",
  },
  ".cm-activeLine": {
    backgroundColor: "rgba(0, 113, 227, 0.04)",
  },
  ".cm-activeLineGutter": {
    backgroundColor: "rgba(0, 113, 227, 0.05)",
    color: "#0071e3",
    fontWeight: "600",
  },
  ".cm-selectionBackground, &.cm-focused .cm-selectionBackground": {
    backgroundColor: "rgba(0, 113, 227, 0.16)",
  },
  ".cm-cursor": {
    borderLeftColor: "#0071e3",
    borderLeftWidth: "1.8px",
  },
  ".cm-matchingBracket": {
    backgroundColor: "rgba(0, 113, 227, 0.14)",
    outline: "1px solid rgba(0, 113, 227, 0.45)",
    borderRadius: "3px",
  },
  ".cm-lintRange-error": {
    backgroundImage: "none",
    textDecoration: "underline wavy #dc2626",
    textUnderlineOffset: "3px",
  },
  ".cm-lintRange-warning": {
    backgroundImage: "none",
    textDecoration: "underline wavy #d97706",
    textUnderlineOffset: "3px",
  },
  ".cm-lintRange-info": {
    backgroundImage: "none",
    textDecoration: "underline dotted #0071e3",
    textUnderlineOffset: "3px",
  },
  ".cm-tooltip": {
    backgroundColor: "#ffffff",
    border: "1px solid #dce3ec",
    borderRadius: "10px",
    boxShadow: "0 10px 28px rgba(15, 23, 42, 0.12), 0 2px 6px rgba(15, 23, 42, 0.06)",
    color: "#0f172a",
    fontFamily: '-apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang SC", Inter, system-ui, sans-serif',
    fontSize: "12px",
    maxWidth: "420px",
    zIndex: "60",
  },
  ".cm-tooltip-lint": {
    padding: "6px",
  },
  ".cm-diagnostic": {
    borderLeft: "none",
    padding: "6px 8px",
  },
  ".cm-diagnosticAction": {
    backgroundColor: "#0071e3",
    color: "#ffffff",
    border: "none",
    borderRadius: "999px",
    padding: "3px 10px",
    fontSize: "11.5px",
    fontWeight: "500",
    cursor: "pointer",
    marginTop: "6px",
    marginLeft: "0",
  },
  ".cm-tooltip-autocomplete": {
    padding: "4px",
  },
  ".cm-tooltip-autocomplete ul li": {
    borderRadius: "6px",
    padding: "4px 8px",
  },
  ".cm-tooltip-autocomplete ul li[aria-selected]": {
    backgroundColor: "#eff6ff",
    color: "#0071e3",
  },
  ".cm-completionDetail": {
    color: "#64748b",
    fontStyle: "normal",
    marginLeft: "8px",
    fontSize: "11px",
  },
  "&.cm-focused": {
    outline: "none",
  },
});

export class SplCodeEditor {
  readonly view: EditorView;
  private readonly readOnlyComp = new Compartment();
  private readonly provider: EditorIntelProvider;
  private suppressChange = false;
  private lastCursorLine = -1;

  constructor(opts: SplCodeEditorOptions) {
    this.provider = opts.provider;
    let debounceTimer: number | undefined;

    const state = EditorState.create({
      doc: opts.initialValue,
      extensions: [
        lineNumbers(),
        lintGutter(),
        highlightActiveLineGutter(),
        highlightActiveLine(),
        history(),
        drawSelection(),
        indentOnInput(),
        bracketMatching(),
        EditorView.lineWrapping,
        keymap.of([...completionKeymap, ...defaultKeymap, ...historyKeymap]),
        this.readOnlyComp.of(EditorState.readOnly.of(Boolean(opts.readOnly))),
        splSyntaxExtension(),
        splHoverExtension(opts.provider),
        splAutocompleteExtension(opts.provider),
        ...(opts.placeholderText ? [placeholder(opts.placeholderText)] : []),
        daylightEditorTheme,
        EditorView.updateListener.of((update) => {
          if (update.docChanged && !this.suppressChange) {
            const text = update.state.doc.toString();
            window.clearTimeout(debounceTimer);
            debounceTimer = window.setTimeout(() => opts.onChange(text), 110);
          }
          if (update.selectionSet && opts.onCursorLine) {
            const head = update.state.selection.main.head;
            const lineNum = update.state.doc.lineAt(head).number;
            if (lineNum !== this.lastCursorLine) {
              this.lastCursorLine = lineNum;
              opts.onCursorLine(lineNum);
            }
          }
        }),
      ],
    });

    this.view = new EditorView({
      state,
      parent: opts.parent,
      ...(opts.root ? { root: opts.root } : {}),
    });
  }

  setValue(text: string): void {
    const cur = this.view.state.doc.toString();
    if (cur === text) return;
    this.suppressChange = true;
    this.view.dispatch({
      changes: { from: 0, to: cur.length, insert: text },
    });
    this.suppressChange = false;
  }

  setReadOnly(readOnly: boolean): void {
    this.view.dispatch({
      effects: this.readOnlyComp.reconfigure(EditorState.readOnly.of(readOnly)),
    });
  }

  refreshLint(): void {
    pushLintDiagnostics(this.view, this.provider);
  }

  selectSpan(startOffset: number, endOffset: number): void {
    const len = this.view.state.doc.length;
    const from = Math.max(0, Math.min(startOffset, len));
    const to = Math.max(from, Math.min(Math.max(endOffset, from + 1), len));
    this.view.dispatch({
      selection: { anchor: from, head: to },
      effects: EditorView.scrollIntoView(from, { y: "center" }),
    });
    this.view.focus();
  }

  insertSnippet(snippet: string): void {
    const doc = this.view.state.doc;
    const head = this.view.state.selection.main.head;
    const isPipeLine = snippet.trimStart().startsWith("|");
    if (isPipeLine) {
      const line = doc.lineAt(head);
      const insert = `${line.text.trim() ? "\n" : ""}${snippet}`;
      const pos = line.to;
      this.view.dispatch({
        changes: { from: pos, to: pos, insert },
        selection: { anchor: pos + insert.length },
        effects: EditorView.scrollIntoView(pos + insert.length, { y: "center" }),
      });
    } else {
      const sel = this.view.state.selection.main;
      this.view.dispatch({
        changes: { from: sel.from, to: sel.to, insert: snippet },
        selection: { anchor: sel.from + snippet.length },
        effects: EditorView.scrollIntoView(sel.from + snippet.length, { y: "center" }),
      });
    }
    this.view.focus();
  }

  destroy(): void {
    this.view.destroy();
  }
}
