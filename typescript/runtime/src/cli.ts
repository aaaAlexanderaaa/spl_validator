#!/usr/bin/env node
// Role: Node >= 22 LTS dual-mode CLI entrypoint (one-shot validate, save hook, batch repo scan, and stdio NDJSON worker).
import { readFileSync } from "node:fs";
import { validate, applyFixes, buildValidationJsonDict } from "@spl-validator/core";
import { loadProjectContext } from "./contextLoader.js";
import { formatBatchMarkdown, formatBatchSarif, runBatchScan } from "./batch.js";
import { runSaveHook } from "./hook.js";
import { runStdioWorker } from "./worker.js";

function readStdin(): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    process.stdin.on("data", (c) => chunks.push(c));
    process.stdin.on("end", () => resolve(Buffer.concat(chunks).toString("utf-8")));
    process.stdin.on("error", reject);
  });
}

const USAGE = `Usage:
  spl-validator [options] [SPL]
  spl-validator hook --file <changed-file> [--repo <dir>] [context options]
  spl-validator batch <dir> [--format json|markdown|sarif] [context options]
  spl-validator worker

Context & Validation Options:
  --spl SPL              SPL query string to validate
  --file PATH            Read SPL from file
  --repo DIR             Repository root for auto-discovering macros.conf / rules
  --macros PATH          Load macros.conf, macro YAML file, or macros directory (repeatable)
  --lookup-csv PATH      Load lookup CSV header file or directory (repeatable)
  --schema PATH          Load known event fields JSON file (repeatable)
  --pack PATH            Load custom command pack JSON file (repeatable)
  --strict               Treat unknown commands as errors
  --strict-macros        Treat undefined macros (when macros are loaded) as errors
  --fix                  Apply safe deterministic AutoFix edits and print rewritten SPL
  --diff                 Print unified diff for suggested safe AutoFix edits
  --format=FMT           text | json (or json | markdown | sarif for batch)
  --advice=GROUP         Warning groups: all, optimization, none, or comma-separated
  -h, --help             Show help

Exit Codes:
  0  Valid
  1  Validation errors found
  2  Usage or context-load error`;

interface ParsedFlags {
  subcommand: "validate" | "hook" | "batch" | "worker";
  positional: string[];
  spl?: string;
  file?: string;
  repo?: string;
  macrosPaths: string[];
  lookupPaths: string[];
  schemaPaths: string[];
  packPaths: string[];
  strict: boolean;
  strictMacros: boolean;
  fix: boolean;
  diff: boolean;
  format: string;
  advice: string;
  help: boolean;
}

function parseFlags(argv: string[]): ParsedFlags {
  const out: ParsedFlags = {
    subcommand: "validate",
    positional: [],
    macrosPaths: [],
    lookupPaths: [],
    schemaPaths: [],
    packPaths: [],
    strict: false,
    strictMacros: false,
    fix: false,
    diff: false,
    format: "",
    advice: "all",
    help: false,
  };

  let start = 0;
  if (argv[0] === "hook" || argv[0] === "batch" || argv[0] === "worker") {
    out.subcommand = argv[0];
    start = 1;
  }

  for (let i = start; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === "-h" || a === "--help") out.help = true;
    else if (a === "--strict") out.strict = true;
    else if (a === "--strict-macros") out.strictMacros = true;
    else if (a === "--fix") out.fix = true;
    else if (a === "--diff") out.diff = true;
    else if (a.startsWith("--format=")) out.format = a.slice("--format=".length).toLowerCase();
    else if (a === "--format" && argv[i + 1]) out.format = argv[++i]!.toLowerCase();
    else if (a.startsWith("--advice=")) out.advice = a.slice("--advice=".length);
    else if (a === "--advice" && argv[i + 1]) out.advice = argv[++i]!;
    else if (a === "--spl" && argv[i + 1]) out.spl = argv[++i]!;
    else if (a.startsWith("--spl=")) out.spl = a.slice("--spl=".length);
    else if (a === "--file" && argv[i + 1]) out.file = argv[++i]!;
    else if (a.startsWith("--file=")) out.file = a.slice("--file=".length);
    else if (a === "--repo" && argv[i + 1]) out.repo = argv[++i]!;
    else if (a.startsWith("--repo=")) out.repo = a.slice("--repo=".length);
    else if (a === "--macros" && argv[i + 1]) out.macrosPaths.push(argv[++i]!);
    else if (a.startsWith("--macros=")) out.macrosPaths.push(a.slice("--macros=".length));
    else if (a === "--lookup-csv" && argv[i + 1]) out.lookupPaths.push(argv[++i]!);
    else if (a.startsWith("--lookup-csv=")) out.lookupPaths.push(a.slice("--lookup-csv=".length));
    else if (a === "--schema" && argv[i + 1]) out.schemaPaths.push(argv[++i]!);
    else if (a.startsWith("--schema=")) out.schemaPaths.push(a.slice("--schema=".length));
    else if (a === "--pack" && argv[i + 1]) out.packPaths.push(argv[++i]!);
    else if (a.startsWith("--pack=")) out.packPaths.push(a.slice("--pack=".length));
    else if (!a.startsWith("-")) out.positional.push(a);
    else {
      throw new Error(`Unknown option: ${a}`);
    }
  }
  return out;
}

async function main(): Promise<void> {
  let flags: ParsedFlags;
  try {
    flags = parseFlags(process.argv.slice(2));
  } catch (e) {
    console.error(e instanceof Error ? e.message : String(e));
    process.exit(2);
  }

  if (flags.help) {
    console.log(USAGE);
    process.exit(0);
  }

  if (flags.subcommand === "worker") {
    await runStdioWorker();
    return;
  }

  let context;
  try {
    context = loadProjectContext({
      macrosPaths: flags.macrosPaths,
      lookupPaths: flags.lookupPaths,
      schemaPaths: flags.schemaPaths,
      packPaths: flags.packPaths,
      repoDir: flags.repo ?? (flags.subcommand === "batch" ? flags.positional[0] : undefined),
    });
  } catch (e) {
    console.error(`Context load error: ${e instanceof Error ? e.message : String(e)}`);
    process.exit(2);
  }

  if (flags.subcommand === "hook") {
    const targetFile = flags.file ?? flags.positional[0];
    if (!targetFile) {
      console.error("Usage: spl-validator hook --file <changed-file> [--repo <dir>]");
      process.exit(2);
    }
    const report = runSaveHook({
      changedFile: targetFile,
      repoDir: flags.repo,
      strict: flags.strict || true,
      strictMacros: flags.strictMacros,
      warningGroups: flags.advice,
      context,
    });
    const fmt = flags.format || "json";
    if (fmt === "json") {
      console.log(JSON.stringify(report, null, 2));
    } else {
      console.log(
        `HOOK [${report.mode}] ${report.valid ? "PASS" : "FAIL"} (${report.checked_files} file(s) checked)`,
      );
      for (const f of report.files) {
        if (!f.valid) {
          for (const e of f.errors) {
            console.error(`  ${f.file}:${e.line}:${e.column} [${e.code}] ${e.message}`);
          }
        }
      }
    }
    process.exit(report.valid ? 0 : 1);
  }

  if (flags.subcommand === "batch") {
    const rootDir = flags.positional[0] ?? flags.repo;
    if (!rootDir) {
      console.error("Usage: spl-validator batch <dir> [--format json|markdown|sarif]");
      process.exit(2);
    }
    const report = runBatchScan({
      rootDir,
      strict: flags.strict,
      strictMacros: flags.strictMacros,
      warningGroups: flags.advice,
      context,
    });
    const fmt = flags.format || "json";
    if (fmt === "markdown" || fmt === "md") {
      console.log(formatBatchMarkdown(report));
    } else if (fmt === "sarif") {
      console.log(JSON.stringify(formatBatchSarif(report), null, 2));
    } else {
      console.log(JSON.stringify(report, null, 2));
    }
    process.exit(report.invalid_files === 0 ? 0 : 1);
  }

  // Default: single-query validation
  let spl = flags.spl ?? "";
  if (!spl && flags.file) {
    try {
      spl = readFileSync(flags.file, "utf-8");
    } catch (e) {
      console.error(`Failed to read file '${flags.file}': ${e instanceof Error ? e.message : String(e)}`);
      process.exit(2);
    }
  }
  if (!spl && flags.positional.length) spl = flags.positional[0]!;
  if (!spl && !process.stdin.isTTY) spl = await readStdin();

  spl = spl.trimEnd();
  if (!spl) {
    console.error("No SPL input supplied. Use --spl, --file, positional SPL, or stdin (--help for usage).");
    process.exit(2);
  }

  const result = validate(spl, {
    strict: flags.strict,
    strictMacros: flags.strictMacros,
    context,
  });

  if (flags.fix || flags.diff) {
    const outcome = applyFixes(spl, result.fixes ?? [], { onlySafe: true });
    if (flags.diff) {
      for (const line of outcome.diff) {
        const prefix = line.kind === "add" ? "+" : line.kind === "remove" ? "-" : " ";
        console.log(`${prefix} ${line.text}`);
      }
      process.exit(0);
    }
    console.log(outcome.fixedSpl);
    process.exit(0);
  }

  const fmt = flags.format || "text";
  if (fmt === "json") {
    console.log(
      JSON.stringify(buildValidationJsonDict(result, result.ast, { warningGroups: flags.advice }), null, 2),
    );
    process.exit(result.is_valid ? 0 : 1);
  }

  console.log(result.is_valid ? "VALID" : "INVALID");
  for (const e of result.errors) {
    console.error(`[${e.code}] ${e.message} @ ${e.start.line}:${e.start.column}`);
  }
  for (const w of result.warnings) {
    console.error(`WARN [${w.code}] ${w.message}`);
  }
  process.exit(result.is_valid ? 0 : 1);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : String(e));
  process.exit(2);
});
