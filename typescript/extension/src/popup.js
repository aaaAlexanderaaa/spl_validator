// Role: Standalone MV3 extension popup directly mounting @spl-validator/workbench (zero local server, zero duplicated UI).
import { SplWorkbench } from "@spl-validator/workbench";

const DEFAULT_SPL = `index=web sourcetype=access_combined
| eval duration_s = round(duration_ms / 1000, 2)
| stats count avg(duration_s) AS avg_s BY host`;

document.addEventListener("DOMContentLoaded", () => {
  const root = document.getElementById("ext-workbench");
  if (!root) return;
  SplWorkbench.create(root, {
    spl: DEFAULT_SPL,
    mode: "compact",
    strict: true,
    canvasHeight: 250,
    title: "SPL Validator",
  });
});
