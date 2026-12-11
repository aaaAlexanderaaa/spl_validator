// Role: Browser localStorage persistence and JSON export/import for user index catalog, local .conf overrides, and lookups.
import type { ConfLayerBundle, IndexSchemaRecord, LookupSchema } from "@spl-validator/core";

export interface PersistedWorkbenchState {
  version: 2;
  indexCatalog: IndexSchemaRecord[];
  confLayers: {
    limitsLocal: string;
    macrosLocal: string;
    propsLocal: string;
    commandsLocal: string;
  };
  lookups: Record<string, LookupSchema>;
}

const DEFAULT_KEY = "spl_validator_workbench_env_v2";

export function emptyPersistedState(): PersistedWorkbenchState {
  return {
    version: 2,
    indexCatalog: [],
    confLayers: {
      limitsLocal: "",
      macrosLocal: "",
      propsLocal: "",
      commandsLocal: "",
    },
    lookups: {},
  };
}

export function loadPersistedState(storageKey = DEFAULT_KEY): PersistedWorkbenchState {
  try {
    if (typeof window === "undefined" || !window.localStorage) return emptyPersistedState();
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return emptyPersistedState();
    const parsed = JSON.parse(raw) as Partial<PersistedWorkbenchState>;
    return {
      version: 2,
      indexCatalog: Array.isArray(parsed.indexCatalog) ? parsed.indexCatalog : [],
      confLayers: {
        limitsLocal: String(parsed.confLayers?.limitsLocal ?? ""),
        macrosLocal: String(parsed.confLayers?.macrosLocal ?? ""),
        propsLocal: String(parsed.confLayers?.propsLocal ?? ""),
        commandsLocal: String(parsed.confLayers?.commandsLocal ?? ""),
      },
      lookups: parsed.lookups && typeof parsed.lookups === "object" ? parsed.lookups : {},
    };
  } catch {
    return emptyPersistedState();
  }
}

export function savePersistedState(state: PersistedWorkbenchState, storageKey = DEFAULT_KEY): void {
  try {
    if (typeof window === "undefined" || !window.localStorage) return;
    window.localStorage.setItem(storageKey, JSON.stringify(state));
  } catch {
    // Ignore quota / private browsing errors gracefully
  }
}

export function persistedToConfBundle(state: PersistedWorkbenchState, baselineMacrosText?: string): ConfLayerBundle {
  return {
    limits: { localText: state.confLayers.limitsLocal },
    macros: { defaultText: baselineMacrosText ?? "", localText: state.confLayers.macrosLocal },
    props: { localText: state.confLayers.propsLocal },
    commands: { localText: state.confLayers.commandsLocal },
  };
}
