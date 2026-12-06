// Role: Batch repository SPL scanner outputting structured JSON, PR-ready Markdown, or SARIF 2.1.0 reports.
import { validate, buildValidationJsonDict, PACKAGE_VERSION } from "@spl-validator/core";
import type { ProjectContext } from "@spl-validator/core";
import { discoverRuleFiles } from "./contextLoader.js";

export interface BatchScanOptions {
  rootDir: string;
  strict?: boolean;
  strictMacros?: boolean;
  warningGroups?: string;
  context?: ProjectContext;
}

export interface BatchFileReport {
  file: string;
  rule_name?: string;
  valid: boolean;
  error_count: number;
  warning_count: number;
  errors: Array<{ code: string; message: string; line: number; column: number; suggestion?: string }>;
  warnings: Array<{ code: string; message: string; line: number; column: number; suggestion?: string }>;
}

export interface BatchReport {
  tool: string;
  version: string;
  root: string;
  total_files: number;
  valid_files: number;
  invalid_files: number;
  total_errors: number;
  total_warnings: number;
  files: BatchFileReport[];
}

export function runBatchScan(options: BatchScanOptions): BatchReport {
  const rules = discoverRuleFiles(options.rootDir);
  const files: BatchFileReport[] = [];
  let validFiles = 0;
  let totalErrors = 0;
  let totalWarnings = 0;

  for (const rule of rules) {
    const res = validate(rule.spl, {
      strict: options.strict ?? false,
      strictMacros: options.strictMacros ?? false,
      context: options.context,
    });
    const payload = buildValidationJsonDict(res, res.ast, {
      warningGroups: options.warningGroups ?? "optimization",
    });
    const errors = (payload.errors as BatchFileReport["errors"]) ?? [];
    const warnings = (payload.warnings as BatchFileReport["warnings"]) ?? [];
    const valid = Boolean(payload.valid);
    if (valid) validFiles += 1;
    totalErrors += errors.length;
    totalWarnings += warnings.length;

    files.push({
      file: rule.relPath,
      ...(rule.ruleName ? { rule_name: rule.ruleName } : {}),
      valid,
      error_count: errors.length,
      warning_count: warnings.length,
      errors,
      warnings,
    });
  }

  return {
    tool: "spl-validator",
    version: PACKAGE_VERSION,
    root: options.rootDir,
    total_files: files.length,
    valid_files: validFiles,
    invalid_files: files.length - validFiles,
    total_errors: totalErrors,
    total_warnings: totalWarnings,
    files,
  };
}

export function formatBatchMarkdown(report: BatchReport): string {
  const lines: string[] = [];
  const pct = report.total_files ? ((report.valid_files / report.total_files) * 100).toFixed(2) : "100.00";
  lines.push(`# SPL Validation Report`);
  lines.push("");
  lines.push(
    `- **Scanned**: ${report.total_files} files | **Valid**: ${report.valid_files} (${pct}%) | **Invalid**: ${report.invalid_files} | **Errors**: ${report.total_errors} | **Warnings**: ${report.total_warnings}`,
  );
  lines.push("");

  const failing = report.files.filter((f) => !f.valid);
  if (!failing.length) {
    lines.push("All scanned SPL rules passed validation.");
    return lines.join("\n");
  }

  lines.push("| File | Status | Errors | Warnings | First Diagnostic |");
  lines.push("| --- | --- | ---: | ---: | --- |");
  for (const f of failing) {
    const first = f.errors[0];
    const msg = first ? `\`${first.code}\` L${first.line}:${first.column} ${first.message.replace(/\|/g, "\\|")}` : "";
    lines.push(`| \`${f.file}\` | INVALID | ${f.error_count} | ${f.warning_count} | ${msg} |`);
  }
  return lines.join("\n");
}

export function formatBatchSarif(report: BatchReport): Record<string, unknown> {
  const rulesMap = new Map<string, { id: string; shortDescription: { text: string } }>();
  const results: Record<string, unknown>[] = [];

  for (const f of report.files) {
    const addItems = (items: BatchFileReport["errors"], level: "error" | "warning") => {
      for (const item of items) {
        if (!rulesMap.has(item.code)) {
          rulesMap.set(item.code, {
            id: item.code,
            shortDescription: { text: `SPL diagnostic ${item.code}` },
          });
        }
        results.push({
          ruleId: item.code,
          level,
          message: {
            text: item.suggestion ? `${item.message} (${item.suggestion})` : item.message,
          },
          locations: [
            {
              physicalLocation: {
                artifactLocation: { uri: f.file.replace(/\\/g, "/") },
                region: {
                  startLine: Math.max(1, item.line),
                  startColumn: Math.max(1, item.column),
                },
              },
            },
          ],
        });
      }
    };
    addItems(f.errors, "error");
    addItems(f.warnings, "warning");
  }

  return {
    $schema: "https://json.schemastore.org/sarif-2.1.0.json",
    version: "2.1.0",
    runs: [
      {
        tool: {
          driver: {
            name: "spl-validator",
            version: report.version,
            rules: [...rulesMap.values()].sort((a, b) => a.id.localeCompare(b.id)),
          },
        },
        results,
      },
    ],
  };
}
