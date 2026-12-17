// Role: Public SPL pipeline nodes, expression slots and branch roles.
import type { Position } from "./tokens.js";
import type { Expression } from "./parser/expressionTypes.js";

// re-export for consumers
export type { Expression } from "./parser/expressionTypes.js";

export interface Pipeline {
  start: Position;
  end: Position;
  commands: Command[];
}

export type SubsearchRole =
  | "predicate" | "scalar" | "relation" | "rowAppend" | "colAppend"
  | "inherit" | "streamBranch" | "unionBranch" | "template";

export interface Subsearch {
  /** Set by the parser; optional so existing consumer-built ASTs remain valid. */
  role?: SubsearchRole;
  start: Position;
  end: Position;
  pipeline: Pipeline | null;
}

export interface Command {
  start: Position;
  end: Position;
  name: string;
  args: Argument[];
  options: Record<string, unknown>;
  /** Half-open source ranges for key=value option slots, in AST coordinates. */
  optionSpans?: Record<string, Pick<Argument, "start" | "end">>;
  clauses: Record<string, Clause>;
  aggregations: Aggregation[];
  subsearch: Subsearch | null;
  subsearches?: Subsearch[];
  predicate?: import("./analyzer/filterTreeTypes.js").FilterNode;
  renamePairs?: RenamePair[];
}

export interface Argument {
  /** Preserve quoting where a field can have the same name as a clause keyword. */
  quote?: "'" | '"';
  start: Position;
  end: Position;
  value: unknown;
}

export interface Clause {
  start: Position;
  end: Position;
  keyword: string;
  fields: string[];
  condition?: Expression;
}

export interface Aggregation {
  start: Position;
  end: Position;
  function: string;
  agg_field: string | null;
  /** The original argument contained an explicit eval(...) wrapper. */
  wrappedEval?: boolean;
  args: Expression[];
  alias: string | null;
}

export interface RenamePair {
  start: Position;
  end: Position;
  old_name: string;
  new_name: string;
}
