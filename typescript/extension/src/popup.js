// Role: Standalone MV3 extension popup mounting the Editor-First SPL Studio in compact mode (zero server, zero permissions).
import { SplWorkbench } from "@spl-validator/workbench";

const DEFAULT_SPL = `index=web sourcetype=access_combined status!=200
| eval duration_s = round(duration_ms / 1000, 2)
| eval is_slow = if(duration_s > 2, 1, 0)
| where is_slow == 1 OR status >= 500
| stats count avg(duration_s) AS avg_s BY host`;

document.addEventListener("DOMContentLoaded", () => {
  const root = document.getElementById("ext-workbench");
  if (!root) return;
  SplWorkbench.create(root, {
    spl: DEFAULT_SPL,
    mode: "compact",
    locale: "zh-CN",
    strict: true,
    canvasHeight: 240,
    title: "SPL Studio",
  });
});
