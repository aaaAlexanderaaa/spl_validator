// Role: Expose Splunk 10.0.1 limits.conf defaults and command semantic warnings sourced from compiled registryData.
import registryData from "../generated/registryData.js";

export interface LimitDef {
  limit: number;
  config: string | null;
  message: string;
}

export interface SemanticWarning {
  message: string;
  suggestion?: string;
}

interface RawLimitsPayload {
  limits: Record<string, number>;
  limitWarnings: Record<string, LimitDef>;
  semanticWarnings: Record<string, SemanticWarning>;
}

const raw = registryData as unknown as RawLimitsPayload;

export const OFFICIAL_LIMITS: Readonly<Record<string, number>> = Object.freeze({ ...raw.limits });
export const LIMITS: Readonly<Record<string, LimitDef>> = Object.freeze({ ...raw.limitWarnings });
export const COMMAND_SEMANTICS: Readonly<Record<string, SemanticWarning>> = Object.freeze({
  ...raw.semanticWarnings,
});

export function getLimit(key: string): LimitDef | undefined {
  return LIMITS[key];
}

export function getSemanticWarning(key: string): SemanticWarning | undefined {
  return COMMAND_SEMANTICS[key];
}
