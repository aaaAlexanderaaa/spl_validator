// Role: Enforce classic command cardinality, branch shapes and mutually exclusive options.
import { parseLookupClause } from "./analyzer/lineageExtractors.js";
import type { Command, Pipeline } from "./ast.js";
import { addError, addWarning, type ValidationResult } from "./models/result.js";
import { isAggregateCommand } from "./parser/commandParser.js";
import { DEFAULT_REGISTRY, type CommandDefJson, type Registry } from "./registry.js";

function hasPosition(cmd: Command): boolean {
  return cmd.args.some(({ value }) =>
    typeof value !== "string" || /[\p{L}\p{N}_*]/u.test(value) || (value.length && /^(?:rex|regex)$/i.test(cmd.name)));
}

function validateArguments(cmd: Command, def: CommandDefJson, result: ValidationResult, registry: Registry): void {
  const name = def.name.toLowerCase();
  const { options } = cmd;
  const args = cmd.args.map(arg => String(arg.value));
  const count = cmd.subsearches?.length ?? (cmd.subsearch ? 1 : 0);
  const has = (key: string) => Object.hasOwn(options, key);
  const fail = (message: string, key = "", reasonId = "command.required", code = "SPL014") => {
    const location = cmd.optionSpans?.[key] ?? cmd;
    addError(result, code, message, location.start, location.end, undefined,
      { reasonId, params: { command: name, key, count, value: has(key) ? String(options[key]) : undefined } });
  };
  const option = (key: string, message: string) => fail(message, key, "option.invalid", "SPL011");

  // These commands already diagnosed their own missing or malformed slots.
  if (["eval", "fieldformat", "where", "bin"].includes(name)) return;
  if (isAggregateCommand(name, registry)) {
    if (name === "streamstats" && has("window") && !/^\d+$/.test(String(options.window))) {
      option("window", "streamstats window must be a non-negative integer");
    }
    return;
  }

  switch (name) {
    case "join": {
      const datasets = args.filter(arg => /^(?:inputlookup|savedsearch|datamodel):.+/i.test(arg));
      if (count + datasets.length !== 1 || (datasets.length && datasets[0] !== args.at(-1))) {
        fail("join requires exactly one named dataset or bracketed subsearch", "dataset", "command.dataset");
      }
      return;
    }
    case "append": case "appendcols": case "appendpipe":
      if (count !== 1 || args.length) fail(name + " requires one bracketed pipeline", "subsearch", "command.branch");
      return;
    case "multisearch":
      if (count < 2 || args.length) fail("multisearch requires at least two bracketed streaming searches",
        "subsearch", "command.branch");
      return;
    case "foreach": {
      if (count !== 1) {
        fail("foreach requires one bracketed template", "template", "command.branch");
        return;
      }
      const mode = String(options.mode ?? "multifield").toLowerCase();
      if (!["multifield", "multivalue", "json_array", "auto_collections"].includes(mode)) {
        option("mode", "Unknown foreach mode");
      } else if (!args.length || (mode !== "multifield" && args.length !== 1)) {
        fail("foreach requires field patterns or one collection", "field_pattern");
      }
      return;
    }
    case "makeresults":
      if (has("format") !== has("data")) fail("makeresults requires format and data together", "format");
      else if (has("format") && !/^(?:json|csv)$/i.test(String(options.format))) {
        option("format", "makeresults format must be csv or json");
      }
      return;
    case "format":
      if (args.length && args.length !== 6) fail("format requires all six row/column delimiters or none",
        "delimiters", "command.format");
      return;
    case "lookup":
      if (parseLookupClause(result._lexSpl ?? result.spl, cmd).invalid) {
        fail("lookup requires a table, matching fields and complete AS / OUTPUT clauses", "field");
      }
      return;
    case "mvexpand": case "makemv":
      if (args.length !== 1) fail(name + " requires exactly one field", "field");
      if (name === "makemv" && has("delim") && has("tokenizer")) {
        option("tokenizer", "makemv delim and tokenizer are mutually exclusive");
      }
      return;
    case "outputlookup":
      if (has("output_format") && !/^splunk_(?:sv|mv)_csv$/i.test(String(options.output_format))) {
        option("output_format", "output_format must be splunk_sv_csv or splunk_mv_csv");
      }
      break;
  }
  if (!def.required_args.length || hasPosition(cmd) || def.required_args.some(has)) return;
  fail(cmd.name + " is missing required arguments (" + def.required_args.join(", ") + ")", def.required_args.join(", "));
}

export function validateCommands(
  pipeline: Pipeline, result: ValidationResult, strict: boolean, registry: Registry = DEFAULT_REGISTRY,
): void {
  for (const cmd of pipeline.commands) {
    const def = registry.getCommand(cmd.name);
    if (def) {
      validateArguments(cmd, def, result, registry);
      continue;
    }
    const details = { reasonId: "command.unknown", params: { command: cmd.name, profile: registry.profile } };
    const message = "Unknown command '" + cmd.name + "'";
    if (strict) addError(result, "SPL013", message, cmd.start, cmd.end, undefined, details);
    else addWarning(result, "SPL006", message + " - validation skipped", cmd.start, cmd.end, undefined, details);
  }
}
