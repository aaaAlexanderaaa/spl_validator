// Role: Pipeline field lineage graph builder and transitive output-origin resolver.
import type { Command, Pipeline } from "../ast.js";
import type { Expression } from "../parser/expressionTypes.js";
import { DEFAULT_REGISTRY } from "../registry.js";
import type { Registry } from "../registry.js";
import { getLookupSchema } from "../context.js";
import type { ProjectContext } from "../context.js";
import {
  DEFAULT_EVENT_FIELDS, TRANSFORMING_DROP_CMDS, classifyStage, collectExprFields,
  commandSlice, extractJoinKeys, extractRexCaptures, formatExpr,
  parseFieldProjection, parseLookupClause, parseRenamePairs, parseTstatsClause,
} from "./lineageExtractors.js";
import { buildOriginTraces } from "./lineageOrigins.js";
import type {
  DataShape, FieldAction, FieldLineageGraph, FieldNode,
  FieldOriginStep, LineageDiagnostic, LineageEdge, StageLineage,
} from "./lineageTypes.js";

export * from "./lineageTypes.js";

export function analyzeLineage(
  pipeline: Pipeline,
  spl: string,
  options?: { registry?: Registry; context?: ProjectContext },
): FieldLineageGraph {
  const registry = options?.registry ?? DEFAULT_REGISTRY;
  const context = options?.context;

  const stages: StageLineage[] = [];
  const nodes: FieldNode[] = [];
  const edges: LineageEdge[] = [];
  const diagnostics: LineageDiagnostic[] = [];

  let active = new Map<string, string>();
  const droppedBy = new Map<string, { stageIndex: number; command: string }>();
  const history = new Map<string, FieldOriginStep[]>();
  const externalSources = new Map<string, Set<string>>();
  let currentShape: DataShape = "events";
  let edgeSeq = 1;

  const nodeId = (stageIdx: number, field: string) => `s${stageIdx}:${field}`;

  const addNode = (stageIdx: number, field: string, action: FieldAction, expression?: string, sourceDetail?: string): string => {
    const id = nodeId(stageIdx, field);
    const existing = nodes.find((n) => n.id === id);
    if (existing) {
      existing.action = action;
      if (expression) existing.expression = expression;
      if (sourceDetail) existing.sourceDetail = sourceDetail;
      return id;
    }
    nodes.push({
      id,
      stageIndex: stageIdx,
      field,
      action,
      ...(expression ? { expression } : {}),
      ...(sourceDetail ? { sourceDetail } : {}),
    });
    return id;
  };

  const link = (
    fromId: string, toId: string, fromStage: number, toStage: number,
    fromField: string, toField: string, kind: LineageEdge["kind"], label?: string,
  ) => {
    edges.push({ id: `e${edgeSeq++}`, fromNodeId: fromId, toNodeId: toId, fromStage, toStage, fromField, toField, kind, ...(label ? { label } : {}) });
  };

  const recordStep = (field: string, step: FieldOriginStep) => {
    const arr = history.get(field) ?? [];
    arr.push(step);
    history.set(field, arr);
  };

  const checkRead = (field: string, stageIdx: number, cmd: Command) => {
    if (!field || field === "*" || field.startsWith("`")) return;
    const dropInfo = droppedBy.get(field);
    if (dropInfo && !active.has(field)) {
      diagnostics.push({
        code: "LIN001",
        field,
        stageIndex: stageIdx,
        command: cmd.name,
        droppedByStage: dropInfo.stageIndex,
        droppedByCommand: dropInfo.command,
        message: `Field '${field}' referenced in '${cmd.name}' was dropped earlier by '${dropInfo.command}' (stage ${dropInfo.stageIndex + 1})`,
        suggestion:
          TRANSFORMING_DROP_CMDS.has(dropInfo.command.toLowerCase())
            ? `Include '${field}' in the BY clause or values(${field}) of '${dropInfo.command}', or use 'eventstats' to keep original fields.`
            : `Keep '${field}' before '${cmd.name}' or adjust '${dropInfo.command}'.`,
        start: cmd.start,
        end: cmd.end,
      });
    }
  };

  const resolveUpstream = (field: string, stageIdx: number): { id: string; fromStage: number } => {
    const existing = active.get(field);
    if (existing) {
      const m = /^s(\d+):/.exec(existing);
      return { id: existing, fromStage: m ? parseInt(m[1]!, 10) : Math.max(0, stageIdx - 1) };
    }
    const id = addNode(0, field, "source", undefined, "raw event");
    active.set(field, id);
    if (!history.has(field)) {
      recordStep(field, { stageIndex: 0, command: pipeline.commands[0]?.name ?? "search", action: "source", inputs: [] });
    }
    return { id, fromStage: 0 };
  };

  for (let i = 0; i < pipeline.commands.length; i++) {
    const cmd = pipeline.commands[i]!;
    const canonical = registry.canonicalCommandName(cmd.name);
    const category = classifyStage(canonical, registry);
    const reads = new Set<string>();
    const writes = new Set<string>();
    const dropped = new Set<string>();
    let dropsUnmentioned = false;

    if (i === 0 && category === "generating") {
      if (canonical === "search" || canonical === "metasearch") {
        currentShape = "events";
        for (const f of DEFAULT_EVENT_FIELDS) {
          active.set(f, addNode(0, f, "source", undefined, "index event"));
          recordStep(f, { stageIndex: 0, command: cmd.name, action: "source", inputs: [] });
        }
        const slice = spl
          .slice(cmd.start.offset, Math.min(spl.length, cmd.end.offset + 1))
          .replace(/"(?:\\.|[^"\\])*"/g, '""');
        for (const m of slice.matchAll(/\b([A-Za-z_][A-Za-z0-9_.]*)\s*(?:=|!=|<=|>=|<|>|\s+(?:NOT\s+)?IN\s*\()/gi)) {
          const fname = m[1]!;
          if (["index", "sourcetype", "source", "host", "earliest", "latest", "and", "or", "not", "in"].includes(fname.toLowerCase())) continue;
          if (!active.has(fname)) {
            active.set(fname, addNode(0, fname, "source", undefined, "index event"));
            recordStep(fname, { stageIndex: 0, command: cmd.name, action: "source", inputs: [] });
          }
          reads.add(fname);
        }
      } else if (canonical === "makeresults") {
        currentShape = "events";
        active.set("_time", addNode(0, "_time", "created", "makeresults"));
        writes.add("_time");
        recordStep("_time", { stageIndex: 0, command: cmd.name, action: "created", inputs: [] });
      } else if (canonical === "inputlookup" || canonical === "inputcsv") {
        currentShape = "events";
        const tbl = typeof cmd.args[0]?.value === "string" ? cmd.args[0]!.value : undefined;
        const schema = tbl ? getLookupSchema(context, tbl) : undefined;
        if (schema) {
          for (const col of schema.fields) {
            active.set(col, addNode(0, col, "source", undefined, `lookup:${schema.name}`));
            writes.add(col);
            const set = externalSources.get(col) ?? new Set<string>();
            set.add(`lookup:${schema.name}`);
            externalSources.set(col, set);
            recordStep(col, { stageIndex: 0, command: cmd.name, action: "source", inputs: [], detail: schema.name });
          }
        }
      } else if (canonical === "tstats" || canonical === "mstats") {
        currentShape = "table";
        const parsed = parseTstatsClause(spl, cmd);
        const byList = cmd.clauses.BY?.fields?.length ? cmd.clauses.BY.fields : parsed.byFields;
        for (const bf of byList) {
          active.set(bf, addNode(0, bf, "grouped", undefined, canonical));
          writes.add(bf);
          recordStep(bf, { stageIndex: 0, command: cmd.name, action: "grouped", inputs: [bf] });
        }
        const outs = parsed.outputs.length ? parsed.outputs : [{ fn: "count", field: null, alias: "count" }];
        for (const o of outs) {
          active.set(o.alias, addNode(0, o.alias, "aggregated", o.field ? `${o.fn}(${o.field})` : o.fn));
          writes.add(o.alias);
          recordStep(o.alias, { stageIndex: 0, command: cmd.name, action: "aggregated", inputs: o.field ? [o.field] : [], detail: o.fn });
        }
      }
    } else if (canonical === "eval") {
      for (const arg of cmd.args) {
        const val = arg.value;
        if (val && typeof val === "object" && "kind" in val && (val as Expression).kind === "Assignment") {
          const assign = val as Extract<Expression, { kind: "Assignment" }>;
          const exprFields = new Set<string>();
          collectExprFields(assign.value, exprFields, spl);
          const exprText = formatExpr(assign.value, spl);
          for (const rf of exprFields) {
            reads.add(rf);
            checkRead(rf, i, cmd);
          }
          const action: FieldAction = active.has(assign.field_name) ? "modified" : "created";
          const toId = addNode(i, assign.field_name, action, exprText);
          for (const rf of exprFields) {
            const up = resolveUpstream(rf, i);
            link(up.id, toId, up.fromStage, i, rf, assign.field_name, "eval", exprText);
          }
          active.set(assign.field_name, toId);
          droppedBy.delete(assign.field_name);
          writes.add(assign.field_name);
          recordStep(assign.field_name, {
            stageIndex: i,
            command: cmd.name,
            action,
            inputs: [...exprFields],
            detail: exprText,
          });
        }
      }
    } else if (canonical === "where") {
      for (const arg of cmd.args) {
        if (arg.value && typeof arg.value === "object" && "kind" in arg.value) {
          const exprFields = new Set<string>();
          collectExprFields(arg.value as Expression, exprFields, spl);
          for (const rf of exprFields) { reads.add(rf); checkRead(rf, i, cmd); }
        }
      }
    } else if (canonical === "rename") {
      for (const [oldName, newName] of parseRenamePairs(spl, cmd)) {
        if (oldName.includes("*") || newName.includes("*")) continue;
        reads.add(oldName); checkRead(oldName, i, cmd);
        const up = resolveUpstream(oldName, i);
        const toId = addNode(i, newName, "renamed", `${oldName} AS ${newName}`);
        link(up.id, toId, up.fromStage, i, oldName, newName, "rename", "AS");
        active.delete(oldName); dropped.add(oldName);
        droppedBy.set(oldName, { stageIndex: i, command: cmd.name });
        active.set(newName, toId); droppedBy.delete(newName); writes.add(newName);
        recordStep(newName, { stageIndex: i, command: cmd.name, action: "renamed", inputs: [oldName], detail: `${oldName} AS ${newName}` });
      }
    } else if (canonical === "rex") {
      const { sourceField, captures, isSed } = extractRexCaptures(spl, cmd);
      reads.add(sourceField); checkRead(sourceField, i, cmd);
      const up = resolveUpstream(sourceField, i);
      if (isSed) {
        const toId = addNode(i, sourceField, "modified", "rex mode=sed");
        link(up.id, toId, up.fromStage, i, sourceField, sourceField, "extract", "sed");
        active.set(sourceField, toId); writes.add(sourceField);
        recordStep(sourceField, { stageIndex: i, command: cmd.name, action: "modified", inputs: [sourceField], detail: "mode=sed" });
      } else {
        for (const cap of captures) {
          const toId = addNode(i, cap, "extracted", `rex(${sourceField})`);
          link(up.id, toId, up.fromStage, i, sourceField, cap, "extract", "rex");
          active.set(cap, toId); droppedBy.delete(cap); writes.add(cap);
          recordStep(cap, { stageIndex: i, command: cmd.name, action: "extracted", inputs: [sourceField], detail: `(?<${cap}>...)` });
        }
      }
    } else if (canonical === "spath") {
      const src = typeof cmd.options["input"] === "string" ? String(cmd.options["input"]) : "_raw";
      const pathOpt = typeof cmd.options["path"] === "string" ? String(cmd.options["path"]) : undefined;
      const outOpt = typeof cmd.options["output"] === "string" ? String(cmd.options["output"]) : pathOpt;
      reads.add(src); checkRead(src, i, cmd);
      if (outOpt) {
        const up = resolveUpstream(src, i);
        const toId = addNode(i, outOpt, "extracted", `spath(${pathOpt ?? src})`);
        link(up.id, toId, up.fromStage, i, src, outOpt, "extract", `spath:${pathOpt ?? ""}`);
        active.set(outOpt, toId); droppedBy.delete(outOpt); writes.add(outOpt);
        recordStep(outOpt, { stageIndex: i, command: cmd.name, action: "extracted", inputs: [src], detail: pathOpt });
      }
    } else if (canonical === "lookup") {
      const parsed = parseLookupClause(spl, cmd);
      for (const k of parsed.keys) { reads.add(k.eventField); checkRead(k.eventField, i, cmd); }
      const keyField = parsed.keys[0]?.eventField;
      const outputs = parsed.outputs.length
        ? parsed.outputs
        : (parsed.table ? (getLookupSchema(context, parsed.table)?.fields ?? []).map((f) => ({ lookupCol: f, destField: f })) : []);
      for (const o of outputs) {
        const toId = addNode(i, o.destField, "enriched", undefined, parsed.table ? `lookup:${parsed.table}.${o.lookupCol}` : "lookup");
        if (keyField) {
          const up = resolveUpstream(keyField, i);
          link(up.id, toId, up.fromStage, i, keyField, o.destField, "lookup", `${parsed.table ?? "lookup"}.${o.lookupCol}`);
        }
        active.set(o.destField, toId); droppedBy.delete(o.destField); writes.add(o.destField);
        if (parsed.table) {
          const set = externalSources.get(o.destField) ?? new Set<string>();
          set.add(`lookup:${parsed.table}.${o.lookupCol}`);
          externalSources.set(o.destField, set);
        }
        recordStep(o.destField, { stageIndex: i, command: cmd.name, action: "enriched", inputs: keyField ? [keyField] : [], detail: parsed.table ? `${parsed.table}.${o.lookupCol}` : o.lookupCol });
      }
    } else if (canonical === "eventstats" || canonical === "streamstats") {
      for (const bf of cmd.clauses.BY?.fields ?? []) {
        reads.add(bf);
        checkRead(bf, i, cmd);
      }
      for (const agg of cmd.aggregations) {
        const outName = agg.alias ?? (agg.agg_field ? `${agg.function}(${agg.agg_field})` : agg.function);
        const inputs = new Set<string>();
        if (agg.agg_field && agg.agg_field !== "*") inputs.add(agg.agg_field);
        for (const a of agg.args) collectExprFields(a, inputs);
        for (const rf of inputs) {
          reads.add(rf);
          checkRead(rf, i, cmd);
        }
        const toId = addNode(i, outName, "aggregated", `${agg.function}(${agg.agg_field ?? ""})`);
        for (const rf of inputs) {
          const up = resolveUpstream(rf, i);
          link(up.id, toId, up.fromStage, i, rf, outName, "aggregate", agg.function);
        }
        active.set(outName, toId);
        droppedBy.delete(outName);
        writes.add(outName);
        recordStep(outName, { stageIndex: i, command: cmd.name, action: "aggregated", inputs: [...inputs], detail: agg.function });
      }
    } else if (TRANSFORMING_DROP_CMDS.has(canonical)) {
      dropsUnmentioned = true;
      currentShape = canonical === "timechart" ? "timeseries" : "table";
      const nextActive = new Map<string, string>();
      const keptNames = new Set<string>();

      if (canonical === "timechart") {
        const upTime = resolveUpstream("_time", i);
        const toTime = addNode(i, "_time", "grouped", "timechart bucket");
        link(upTime.id, toTime, upTime.fromStage, i, "_time", "_time", "group_by", "timechart");
        nextActive.set("_time", toTime);
        keptNames.add("_time");
        writes.add("_time");
      }

      for (const bf of [...(cmd.clauses.BY?.fields ?? []), ...(cmd.clauses.OVER?.fields ?? [])]) {
        reads.add(bf);
        checkRead(bf, i, cmd);
        const up = resolveUpstream(bf, i);
        const toId = addNode(i, bf, "grouped", `${canonical} BY`);
        link(up.id, toId, up.fromStage, i, bf, bf, "group_by", "BY");
        nextActive.set(bf, toId);
        keptNames.add(bf);
        writes.add(bf);
        recordStep(bf, { stageIndex: i, command: cmd.name, action: "grouped", inputs: [bf] });
      }

      if (canonical === "top" || canonical === "rare") {
        for (const arg of cmd.args) {
          if (typeof arg.value === "string" && arg.value && !/^\d+$/.test(arg.value)) {
            reads.add(arg.value);
            checkRead(arg.value, i, cmd);
            const up = resolveUpstream(arg.value, i);
            const toId = addNode(i, arg.value, "grouped", canonical);
            link(up.id, toId, up.fromStage, i, arg.value, arg.value, "group_by", canonical);
            nextActive.set(arg.value, toId);
            keptNames.add(arg.value);
            writes.add(arg.value);
          }
        }
        for (const synth of ["count", "percent"]) {
          const toId = addNode(i, synth, "aggregated", canonical);
          nextActive.set(synth, toId);
          keptNames.add(synth);
          writes.add(synth);
          recordStep(synth, { stageIndex: i, command: cmd.name, action: "aggregated", inputs: [...reads], detail: canonical });
        }
      } else {
        for (const agg of cmd.aggregations) {
          const outName = agg.alias ?? (agg.agg_field ? `${agg.function}(${agg.agg_field})` : agg.function);
          const inputs = new Set<string>();
          if (agg.agg_field && agg.agg_field !== "*") inputs.add(agg.agg_field);
          for (const a of agg.args) collectExprFields(a, inputs);
          for (const rf of inputs) {
            reads.add(rf);
            checkRead(rf, i, cmd);
          }
          const toId = addNode(i, outName, "aggregated", `${agg.function}(${agg.agg_field ?? ""})`);
          for (const rf of inputs) {
            const up = resolveUpstream(rf, i);
            link(up.id, toId, up.fromStage, i, rf, outName, "aggregate", agg.function);
          }
          nextActive.set(outName, toId);
          keptNames.add(outName);
          writes.add(outName);
          recordStep(outName, { stageIndex: i, command: cmd.name, action: "aggregated", inputs: [...inputs], detail: agg.function });
        }
      }

      for (const prevField of active.keys()) {
        if (!keptNames.has(prevField)) {
          dropped.add(prevField);
          droppedBy.set(prevField, { stageIndex: i, command: cmd.name });
        }
      }
      for (const k of keptNames) droppedBy.delete(k);
      active = nextActive;
    } else if (canonical === "fields" || canonical === "table") {
      const { isExclude, listed } = parseFieldProjection(spl, cmd);
      if (isExclude && canonical === "fields") {
        for (const f of listed) {
          if (f === "*") continue;
          active.delete(f);
          dropped.add(f);
          droppedBy.set(f, { stageIndex: i, command: cmd.name });
        }
      } else if (listed.length && !listed.includes("*")) {
        dropsUnmentioned = true;
        const keep = new Set(listed);
        if (canonical === "fields") {
          for (const internal of ["_time", "_raw"]) if (active.has(internal)) keep.add(internal);
        }
        const nextActive = new Map<string, string>();
        for (const f of keep) {
          reads.add(f);
          checkRead(f, i, cmd);
          const up = resolveUpstream(f, i);
          const toId = addNode(i, f, "passthrough", canonical);
          link(up.id, toId, up.fromStage, i, f, f, "passthrough", canonical);
          nextActive.set(f, toId);
        }
        for (const prevField of active.keys()) {
          if (!keep.has(prevField)) {
            dropped.add(prevField);
            droppedBy.set(prevField, { stageIndex: i, command: cmd.name });
          }
        }
        active = nextActive;
      }
    } else if (canonical === "sort" || canonical === "dedup") {
      for (const arg of cmd.args) {
        if (typeof arg.value === "string") {
          const clean = arg.value.replace(/^[+-]/, "");
          if (clean && !/^\d+$/.test(clean) && clean !== "*") {
            reads.add(clean);
            checkRead(clean, i, cmd);
          }
        }
      }
    } else if (canonical === "bin") {
      const target = typeof cmd.args[0]?.value === "string" ? cmd.args[0]!.value : undefined;
      if (target) {
        reads.add(target);
        checkRead(target, i, cmd);
        const up = resolveUpstream(target, i);
        const toId = addNode(i, target, "modified", "bin");
        link(up.id, toId, up.fromStage, i, target, target, "eval", "bin");
        active.set(target, toId);
        writes.add(target);
      }
    } else if (canonical === "join") {
      for (const k of extractJoinKeys(cmd)) {
        reads.add(k);
        checkRead(k, i, cmd);
      }
    } else if (canonical === "strcat") {
      const names = cmd.args.map((a) => (typeof a.value === "string" ? a.value : "")).filter(Boolean);
      if (names.length >= 2) {
        const dest = names[names.length - 1]!;
        const srcs = names.slice(0, -1);
        const toId = addNode(i, dest, "created", `strcat(${srcs.join(", ")})`);
        for (const s of srcs) {
          reads.add(s);
          checkRead(s, i, cmd);
          const up = resolveUpstream(s, i);
          link(up.id, toId, up.fromStage, i, s, dest, "eval", "strcat");
        }
        active.set(dest, toId);
        droppedBy.delete(dest);
        writes.add(dest);
        recordStep(dest, { stageIndex: i, command: cmd.name, action: "created", inputs: srcs, detail: "strcat" });
      }
    }

    stages.push({
      stageIndex: i,
      command: cmd.name,
      canonicalCommand: canonical,
      category,
      dataShape: currentShape,
      snippet: commandSlice(spl, cmd),
      start: cmd.start,
      end: cmd.end,
      reads: [...reads],
      writes: [...writes],
      dropped: [...dropped],
      activeFields: [...active.keys()],
      dropsUnmentioned,
    });
  }

  return {
    stages,
    nodes,
    edges,
    finalFields: [...active.keys()],
    outputOrigins: buildOriginTraces([...active.keys()], Math.max(0, stages.length - 1), history, externalSources),
    diagnostics,
  };
}
