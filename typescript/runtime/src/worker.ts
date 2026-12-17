// Role: Lazy stdio NDJSON worker server for long-lived host processes (e.g. Python rule-management services).
import readline from "node:readline";
import {
  validate,
  expandMacros,
  applyFixes,
  buildValidationJsonDict,
  DEFAULT_PROFILE,
  PACKAGE_VERSION,
} from "@spl-validator/core";
import type { ProjectContext } from "@spl-validator/core";
import { loadProjectContext } from "./contextLoader.js";
import { runBatchScan } from "./batch.js";
import { runSaveHook } from "./hook.js";

interface WorkerRequest {
  id?: string | number;
  method: string;
  params?: Record<string, unknown>;
}

function resolveWorkerContext(params: Record<string, unknown>): ProjectContext | undefined {
  const inlineCtx = params.context as ProjectContext | undefined;
  const macrosPaths = Array.isArray(params.macrosPaths) ? (params.macrosPaths as string[]) : undefined;
  const lookupPaths = Array.isArray(params.lookupPaths) ? (params.lookupPaths as string[]) : undefined;
  const schemaPaths = Array.isArray(params.schemaPaths) ? (params.schemaPaths as string[]) : undefined;
  const packPaths = Array.isArray(params.packPaths) ? (params.packPaths as string[]) : undefined;
  const repoDir = typeof params.repoDir === "string" ? params.repoDir : undefined;

  if (!macrosPaths && !lookupPaths && !schemaPaths && !packPaths && !repoDir) {
    return inlineCtx;
  }
  const diskCtx = loadProjectContext({ macrosPaths, lookupPaths, schemaPaths, packPaths, repoDir });
  return {
    ...diskCtx,
    ...inlineCtx,
    macros: { ...(diskCtx.macros ?? {}), ...(inlineCtx?.macros ?? {}) },
    lookups: { ...(diskCtx.lookups ?? {}), ...(inlineCtx?.lookups ?? {}) },
  };
}

export async function runStdioWorker(): Promise<void> {
  const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });

  const writeResponse = (obj: Record<string, unknown>) => {
    process.stdout.write(`${JSON.stringify(obj)}\n`);
  };

  for await (const rawLine of rl) {
    const line = rawLine.trim();
    if (!line) continue;

    let req: WorkerRequest;
    try {
      req = JSON.parse(line) as WorkerRequest;
    } catch (e) {
      writeResponse({ id: null, ok: false, error: `Invalid JSON: ${String(e)}` });
      continue;
    }

    const id = req.id ?? null;
    const params = req.params ?? {};

    try {
      if (req.method === "ping") {
        writeResponse({ id, ok: true, result: { status: "ready", version: PACKAGE_VERSION } });
      } else if (req.method === "shutdown") {
        writeResponse({ id, ok: true, result: { status: "bye" } });
        rl.close();
        return;
      } else if (req.method === "validate") {
        const spl = String(params.spl ?? "");
        const context = resolveWorkerContext(params);
        if (params.profile !== undefined && params.profile !== "10.0" && params.profile !== DEFAULT_PROFILE) {
          throw new Error("Unsupported classic SPL profile");
        }
        const res = validate(spl, {
          strict: Boolean(params.strict ?? false),
          strictMacros: Boolean(params.strictMacros ?? false),
          liveEditing: params.liveEditing === true,
          profile: params.profile === "10.0" ? "10.0" : DEFAULT_PROFILE,
          context,
        });
        const payload = buildValidationJsonDict(res, res.ast, {
          warningGroups: typeof params.advice === "string" ? params.advice : "all",
        });
        writeResponse({ id, ok: true, result: payload });
      } else if (req.method === "expand_macros") {
        const spl = String(params.spl ?? "");
        const context = resolveWorkerContext(params);
        const exp = expandMacros(spl, context, { strictMacros: Boolean(params.strictMacros ?? false) });
        writeResponse({ id, ok: true, result: exp });
      } else if (req.method === "analyze_lineage") {
        const spl = String(params.spl ?? "");
        const context = resolveWorkerContext(params);
        const res = validate(spl, { strict: Boolean(params.strict ?? false), context });
        writeResponse({ id, ok: true, result: res.lineage ?? null });
      } else if (req.method === "autofix") {
        const spl = String(params.spl ?? "");
        const context = resolveWorkerContext(params);
        const res = validate(spl, { strict: Boolean(params.strict ?? false), context });
        const outcome = applyFixes(spl, res.fixes ?? [], { onlySafe: Boolean(params.onlySafe ?? true) });
        writeResponse({ id, ok: true, result: { edits: res.fixes ?? [], ...outcome } });
      } else if (req.method === "hook") {
        const context = resolveWorkerContext(params);
        const report = runSaveHook({
          changedFile: String(params.file ?? ""),
          repoDir: typeof params.repoDir === "string" ? params.repoDir : undefined,
          strict: params.strict === undefined ? true : Boolean(params.strict),
          strictMacros: Boolean(params.strictMacros ?? false),
          warningGroups: typeof params.advice === "string" ? params.advice : "optimization",
          context,
        });
        writeResponse({ id, ok: true, result: report });
      } else if (req.method === "batch") {
        const context = resolveWorkerContext(params);
        const report = runBatchScan({
          rootDir: String(params.rootDir ?? "."),
          strict: Boolean(params.strict ?? false),
          strictMacros: Boolean(params.strictMacros ?? false),
          warningGroups: typeof params.advice === "string" ? params.advice : "optimization",
          context,
        });
        writeResponse({ id, ok: true, result: report });
      } else {
        writeResponse({ id, ok: false, error: `Unknown method '${req.method}'` });
      }
    } catch (err) {
      writeResponse({ id, ok: false, error: err instanceof Error ? err.message : String(err) });
    }
  }
}
