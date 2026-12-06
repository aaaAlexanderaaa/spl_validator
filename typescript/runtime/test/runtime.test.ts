// Role: End-to-end tests for single-file spl-validator.cjs CLI, hooks, macro reverse-impact, batch JSON/Markdown/SARIF, and Python stdlib worker.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const runtimeRoot = path.resolve(__dirname, "..");
const bundlePath = path.join(runtimeRoot, "dist", "spl-validator.cjs");
const pyClientDir = path.join(runtimeRoot, "python");

function makeFixtureRepo(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "spl-validator-rt-"));
  fs.mkdirSync(path.join(dir, "default"), { recursive: true });
  fs.mkdirSync(path.join(dir, "rules"), { recursive: true });

  fs.writeFileSync(
    path.join(dir, "default", "macros.conf"),
    `[base_idx]
definition = index=windows

[wrapped_idx]
definition = \`base_idx\` EventCode=4625

[broken_macro]
definition = | eval bad = dc(host)
`,
  );

  fs.writeFileSync(path.join(dir, "users.csv"), "user,email,role\nalice,a@example.com,admin\n");

  fs.writeFileSync(
    path.join(dir, "rules", "ok_rule.spl"),
    "`wrapped_idx` | lookup users user OUTPUT email | stats count BY email\n",
  );
  fs.writeFileSync(
    path.join(dir, "rules", "bad_rule.yml"),
    `name: Broken Macro Consumer
search: |-
  \`base_idx\`
  \`broken_macro\`
  | stats count
`,
  );
  fs.writeFileSync(
    path.join(dir, "rules", "unrelated.spl"),
    "index=firewall | stats count BY src_ip\n",
  );
  return dir;
}

describe("single-file dual-mode spl-validator.cjs", () => {
  it("runs one-shot CLI with deterministic exit codes (0 valid, 1 invalid, 2 usage/context error)", () => {
    const repo = makeFixtureRepo();
    try {
      const ok = spawnSync(
        process.execPath,
        [bundlePath, "--format=json", "--strict", "--macros", path.join(repo, "default", "macros.conf"), "--spl", "`wrapped_idx` | stats count BY host"],
        { encoding: "utf8" },
      );
      assert.equal(ok.status, 0, ok.stderr);
      const parsed = JSON.parse(ok.stdout);
      assert.equal(parsed.valid, true);
      assert.equal(parsed.macro_expansion.did_expand, true);

      const bad = spawnSync(process.execPath, [bundlePath, "--format=json", "--spl", "| stats count"], {
        encoding: "utf8",
      });
      assert.equal(bad.status, 1);
      assert.equal(JSON.parse(bad.stdout).valid, false);

      const usageErr = spawnSync(process.execPath, [bundlePath, "--macros", "/nonexistent/macros.conf", "--spl", "index=a"], {
        encoding: "utf8",
      });
      assert.equal(usageErr.status, 2);
    } finally {
      fs.rmSync(repo, { recursive: true, force: true });
    }
  });

  it("runs save-time hook and macros.conf reverse-impact revalidation (including transitive macros)", () => {
    const repo = makeFixtureRepo();
    try {
      // Saving macros.conf triggers reverse-impact check ONLY on rules depending on changed macros (skips unrelated.spl)
      const hookRes = spawnSync(
        process.execPath,
        [bundlePath, "hook", "--file", path.join(repo, "default", "macros.conf"), "--repo", repo, "--format=json"],
        { encoding: "utf8" },
      );
      assert.equal(hookRes.status, 1, "bad_rule.yml should fail reverse-impact check");
      const report = JSON.parse(hookRes.stdout);
      assert.equal(report.mode, "macro_reverse_impact");
      assert.equal(report.checked_files, 2, "Only the 2 rules referencing macros should be checked");
      assert.ok(report.impacted_macros.includes("wrapped_idx"));
      const byFile = Object.fromEntries(report.files.map((f: { file: string; valid: boolean }) => [f.file, f.valid]));
      assert.equal(byFile[path.join("rules", "ok_rule.spl")], true);
      assert.equal(byFile[path.join("rules", "bad_rule.yml")], false);
    } finally {
      fs.rmSync(repo, { recursive: true, force: true });
    }
  });

  it("runs batch repository scans in JSON, Markdown, and SARIF 2.1.0 formats", () => {
    const repo = makeFixtureRepo();
    try {
      const jsonRun = spawnSync(process.execPath, [bundlePath, "batch", repo, "--strict", "--format=json"], {
        encoding: "utf8",
      });
      assert.equal(jsonRun.status, 1);
      const batch = JSON.parse(jsonRun.stdout);
      assert.equal(batch.total_files, 3);
      assert.equal(batch.valid_files, 2);
      assert.equal(batch.invalid_files, 1);

      const mdRun = spawnSync(process.execPath, [bundlePath, "batch", repo, "--strict", "--format=markdown"], {
        encoding: "utf8",
      });
      assert.equal(mdRun.status, 1);
      assert.ok(mdRun.stdout.includes("# SPL Validation Report"));
      assert.ok(mdRun.stdout.includes("bad_rule.yml"));

      const sarifRun = spawnSync(process.execPath, [bundlePath, "batch", repo, "--strict", "--format=sarif"], {
        encoding: "utf8",
      });
      assert.equal(sarifRun.status, 1);
      const sarif = JSON.parse(sarifRun.stdout);
      assert.equal(sarif.version, "2.1.0");
      assert.equal(sarif.runs[0].tool.driver.name, "spl-validator");
      assert.ok(sarif.runs[0].results.some((r: { ruleId: string }) => r.ruleId === "SPL021"));
    } finally {
      fs.rmSync(repo, { recursive: true, force: true });
    }
  });

  it("serves lazy stdio NDJSON worker via the zero-dependency Python stdlib client", () => {
    const repo = makeFixtureRepo();
    try {
      const pyScript = `
import json, sys
sys.path.insert(0, ${JSON.stringify(pyClientDir)})
from spl_validator_client import SplValidatorClient

with SplValidatorClient(bundle_path=${JSON.stringify(bundlePath)}) as client:
    p = client.ping()
    v1 = client.validate("\`wrapped_idx\` | stats count BY host", strict=True, repo_dir=${JSON.stringify(repo)})
    v2 = client.validate("| stats count", strict=True)
    print(json.dumps({"ping": p["status"], "v1": v1["valid"], "v2": v2["valid"]}))
`;
      const run = spawnSync("python3", ["-c", pyScript], { encoding: "utf8" });
      assert.equal(run.status, 0, run.stderr);
      const out = JSON.parse(run.stdout.trim());
      assert.deepEqual(out, { ping: "ready", v1: true, v2: false });
    } finally {
      fs.rmSync(repo, { recursive: true, force: true });
    }
  });
});
