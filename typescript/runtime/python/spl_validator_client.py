"""Zero-dependency Python standard-library client for the Node >= 22 dual-mode spl-validator worker.

Supports lazy worker spawning over stdio NDJSON so long-lived Python rule-management services
avoid per-query Node startup overhead, while remaining free of third-party Python packages.
"""

from __future__ import annotations

import json
import shutil
import subprocess
from pathlib import Path
from typing import Any


class SplValidatorError(RuntimeError):
    """Raised when the underlying spl-validator worker returns an error or exits unexpectedly."""


def _default_bundle_path() -> Path:
    return Path(__file__).resolve().parents[1] / "dist" / "spl-validator.cjs"


class SplValidatorClient:
    """Lazy stdio NDJSON client talking to `spl-validator.cjs worker` (or a standalone SEA binary)."""

    def __init__(
        self,
        bundle_path: str | Path | None = None,
        *,
        executable: str | Path | None = None,
        node_bin: str = "node",
    ) -> None:
        self._executable = Path(executable) if executable else None
        self._bundle = Path(bundle_path) if bundle_path else _default_bundle_path()
        self._node_bin = node_bin
        self._proc: subprocess.Popen[str] | None = None
        self._next_id = 1

    def _command(self, *subargs: str) -> list[str]:
        if self._executable is not None:
            return [str(self._executable), *subargs]
        node = shutil.which(self._node_bin) or self._node_bin
        return [node, str(self._bundle), *subargs]

    def _ensure_worker(self) -> subprocess.Popen[str]:
        if self._proc is not None and self._proc.poll() is None:
            return self._proc
        self._proc = subprocess.Popen(
            self._command("worker"),
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            bufsize=1,
        )
        return self._proc

    def call(self, method: str, params: dict[str, Any] | None = None) -> Any:
        proc = self._ensure_worker()
        assert proc.stdin is not None and proc.stdout is not None
        req_id = self._next_id
        self._next_id += 1
        payload = {"id": req_id, "method": method, "params": params or {}}
        proc.stdin.write(json.dumps(payload) + "\n")
        proc.stdin.flush()

        raw = proc.stdout.readline()
        if not raw:
            err = proc.stderr.read() if proc.stderr else ""
            raise SplValidatorError(f"Worker closed stdout unexpectedly: {err.strip()}")
        resp = json.loads(raw)
        if not resp.get("ok"):
            raise SplValidatorError(str(resp.get("error", "Unknown worker error")))
        return resp["result"]

    def ping(self) -> dict[str, Any]:
        return dict(self.call("ping"))

    def validate(
        self,
        spl: str,
        *,
        strict: bool = False,
        strict_macros: bool = False,
        live_editing: bool = False,
        profile: str | None = None,
        advice: str = "all",
        context: dict[str, Any] | None = None,
        macros_paths: list[str] | None = None,
        lookup_paths: list[str] | None = None,
        repo_dir: str | None = None,
    ) -> dict[str, Any]:
        params: dict[str, Any] = {
            "spl": spl,
            "strict": strict,
            "strictMacros": strict_macros,
            "liveEditing": live_editing,
            "advice": advice,
        }
        if profile is not None:
            params["profile"] = profile
        if context is not None:
            params["context"] = context
        if macros_paths:
            params["macrosPaths"] = macros_paths
        if lookup_paths:
            params["lookupPaths"] = lookup_paths
        if repo_dir:
            params["repoDir"] = repo_dir
        return dict(self.call("validate", params))

    def hook(
        self,
        file: str,
        *,
        repo_dir: str | None = None,
        strict: bool = True,
        macros_paths: list[str] | None = None,
    ) -> dict[str, Any]:
        params: dict[str, Any] = {"file": file, "strict": strict}
        if repo_dir:
            params["repoDir"] = repo_dir
        if macros_paths:
            params["macrosPaths"] = macros_paths
        return dict(self.call("hook", params))

    def batch(
        self,
        root_dir: str,
        *,
        strict: bool = False,
        macros_paths: list[str] | None = None,
    ) -> dict[str, Any]:
        params: dict[str, Any] = {"rootDir": root_dir, "strict": strict}
        if macros_paths:
            params["macrosPaths"] = macros_paths
        return dict(self.call("batch", params))

    def close(self) -> None:
        if self._proc is None:
            return
        try:
            if self._proc.poll() is None:
                self.call("shutdown")
        except Exception:
            pass
        finally:
            try:
                self._proc.terminate()
                self._proc.wait(timeout=2)
            except Exception:
                self._proc.kill()
            self._proc = None

    def __enter__(self) -> "SplValidatorClient":
        return self

    def __exit__(self, *_exc: object) -> None:
        self.close()
