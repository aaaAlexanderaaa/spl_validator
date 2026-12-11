// Role: Full SPL Studio entrypoint bundling CodeMirror 6 hover/autocomplete 10.0 Reference Lookup, demos, and Reference Drawer.
import { SplWorkbench, registerReferenceAssets } from "./workbench.js";
import { autoMountSplWorkbenches, defineSplWorkbenchElement } from "./element.js";
import { renderReferencePanel } from "./referenceView.js";
import { REFERENCE_DATA } from "./generated/referenceData.js";
import type { ReferenceCommandEntry, ReferenceFunctionEntry } from "./generated/referenceData.js";

const cmdByName = new Map<string, ReferenceCommandEntry>();
for (const c of REFERENCE_DATA.commands) {
  cmdByName.set(c.name.toLowerCase(), c);
  for (const a of c.aliases) cmdByName.set(a.toLowerCase(), c);
}
const fnByName = new Map<string, ReferenceFunctionEntry>();
for (const f of REFERENCE_DATA.functions) {
  fnByName.set(f.name.toLowerCase(), f);
}

registerReferenceAssets({
  renderer: renderReferencePanel,
  lookup: {
    getCommand: (name) => cmdByName.get(name.toLowerCase()),
    getFunction: (name) => fnByName.get(name.toLowerCase()),
    listCommands: () => REFERENCE_DATA.commands,
    listFunctions: () => REFERENCE_DATA.functions,
  },
  demos: REFERENCE_DATA.demos,
});

export * from "./index.js";
export { renderReferencePanel, REFERENCE_DATA };

if (typeof window !== "undefined") {
  const g = window as unknown as Record<string, unknown>;
  g.SplWorkbench = SplWorkbench;
  g.SPL_REFERENCE_DATA = REFERENCE_DATA;
  g.autoMountSplWorkbenches = autoMountSplWorkbenches;
  defineSplWorkbenchElement();
}
