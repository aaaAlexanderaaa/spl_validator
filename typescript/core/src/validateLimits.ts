import type { Command, Pipeline } from "./ast.js";
import { addWarning } from "./models/result.js";
import type { ValidationResult } from "./models/result.js";
import { DEFAULT_REGISTRY } from "./registry.js";
import type { Registry } from "./registry.js";
import { getLimit, OFFICIAL_LIMITS } from "./analyzer/limitsSemantic.js";

const LIMIT_KEY_TO_CONF: Record<string, { confKey: string; unit: string }> = {
  subsearch: { confKey: "subsearch.maxout", unit: "results" },
  join_subsearch: { confKey: "join.subsearch_maxout", unit: "results" },
  transaction: { confKey: "transaction.maxevents", unit: "events" },
  stats_memory: { confKey: "default.max_mem_usage_mb", unit: "MB memory" },
  mvexpand: { confKey: "mvexpand.max_mem_usage_mb", unit: "MB memory" },
  append: { confKey: "append.maxout", unit: "rows" },
  correlate: { confKey: "correlate.maxfields", unit: "fields" },
};

export function validateLimits(
  pipeline: Pipeline,
  result: ValidationResult,
  registry: Registry = DEFAULT_REGISTRY,
  effectiveLimits?: Record<string, number>,
): void {
  const limitHits = new Map<string, { cmd: Command; msg: string }[]>();

  for (const cmd of pipeline.commands) {
    const cmdDef = registry.getCommand(cmd.name);
    if (!cmdDef?.limit_key) continue;
    const cname = cmdDef.name.toLowerCase();

    if (cname === "head" || cname === "tail") {
      let hasCount = false;
      if ("limit" in cmd.options || "count" in cmd.options) hasCount = true;
      else {
        for (const a of cmd.args) {
          if (typeof a.value === "string") {
            const n = parseInt(a.value, 10);
            if (!Number.isNaN(n)) {
              hasCount = true;
              break;
            }
          }
        }
      }
      if (hasCount) continue;
    }

    if (cname === "sort") {
      if ("limit" in cmd.options) continue;
      if (cmd.args.length) {
        const a0 = cmd.args[0]!;
        if (typeof a0.value === "string") {
          const n = parseInt(a0.value, 10);
          if (!Number.isNaN(n)) continue;
        }
      }
    }

    if (cname === "transaction" && "maxevents" in cmd.options) continue;
    if (cname === "join" && "max" in cmd.options) continue;
    if ((cname === "append" || cname === "appendcols") && "maxout" in cmd.options) continue;

    const limit = getLimit(cmdDef.limit_key);
    if (limit) {
      let msg = limit.message;
      const mapping = LIMIT_KEY_TO_CONF[cmdDef.limit_key];
      if (mapping && effectiveLimits && mapping.confKey in effectiveLimits) {
        const activeVal = effectiveLimits[mapping.confKey]!;
        const baselineVal = OFFICIAL_LIMITS[mapping.confKey];
        if (activeVal === 0) {
          // Local limits.conf explicitly disables the cap (unlimited).
          continue;
        }
        if (baselineVal !== undefined && activeVal !== baselineVal) {
          msg = `${cmd.name} limited to ${activeVal.toLocaleString("en-US")} ${mapping.unit} via local/limits.conf [${mapping.confKey.replace(".", "] ")} (default ${baselineVal.toLocaleString("en-US")}).`;
        }
      }
      const code = `LIM${cmdDef.limit_key.toUpperCase().slice(0, 3)}`;
      if (!limitHits.has(code)) limitHits.set(code, []);
      limitHits.get(code)!.push({ cmd, msg });
    }
  }

  for (const [code, hits] of limitHits) {
    if (hits.length === 1) {
      const { cmd, msg } = hits[0]!;
      addWarning(result, code, `${cmd.name}: ${msg}`, cmd.start, cmd.end);
    } else {
      const lines = hits.map((h) => String(h.cmd.start.line));
      const names = [...new Set(hits.map((h) => h.cmd.name))].join("/");
      const first = hits[0]!;
      const last = hits[hits.length - 1]!;
      addWarning(
        result,
        code,
        `${hits.length} ${names} commands (lines ${lines.join(", ")}): ${first.msg}`,
        first.cmd.start,
        last.cmd.end,
      );
    }
  }
}
