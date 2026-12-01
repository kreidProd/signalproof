#!/usr/bin/env python3
"""Overnight verification loop for CommandDesk (max 12 iterations, stops on 2 green)."""

from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

ROOT_DIR = Path(__file__).resolve().parent.parent
TAURI_DIR = ROOT_DIR / "src-tauri"
SCRIPTS_DIR = ROOT_DIR / "scripts"
REPORT_PATH = ROOT_DIR / "docs" / "overnight_report.md"


def build_env(db_path: Path) -> dict[str, str]:
    env = os.environ.copy()
    cargo_bin = str(Path.home() / ".cargo" / "bin")
    if cargo_bin not in env.get("PATH", ""):
        env["PATH"] = f"{cargo_bin}:{env.get('PATH', '')}"
    env["COMMANDDESK_DB_PATH"] = str(db_path)
    return env


def run_step(name: str, cmd: list[str], cwd: Path, env: dict[str, str]) -> tuple[bool, str]:
    proc = subprocess.run(cmd, cwd=str(cwd), env=env, capture_output=True, text=True, check=False)
    if proc.returncode == 0:
        return True, f"{name}: ok"
    tail = (proc.stderr or proc.stdout or "").strip()[-400:]
    return False, f"{name}: failed ({tail})"


def run_static_gates(env: dict[str, str]) -> tuple[int, int, list[str]]:
    gate_script = str(Path.home() / ".gemini" / "harness" / "gate.mjs")
    checks = [
        ("cargo_clippy", ["cargo", "clippy", "--offline", "--all-targets", "--", "-D", "warnings"], TAURI_DIR),
        ("cargo_test", ["cargo", "test", "--offline"], TAURI_DIR),
        ("npm_typecheck", ["npm", "run", "typecheck"], ROOT_DIR),
        ("npm_lint", ["npm", "run", "lint"], ROOT_DIR),
        ("npm_test", ["npm", "test", "--", "--run", "--passWithNoTests"], ROOT_DIR),
        ("npm_build", ["npm", "run", "build"], ROOT_DIR),
        ("harness_gate", ["node", gate_script], ROOT_DIR),
    ]
    passed = 0
    failed = 0
    notes: list[str] = []
    for name, cmd, cwd in checks:
        ok, msg = run_step(name, cmd, cwd, env)
        notes.append(msg)
        if ok:
            passed += 1
        else:
            failed += 1
    return passed, failed, notes


def wait_for_server(url: str, timeout_s: float = 20.0) -> bool:
    deadline = time.monotonic() + timeout_s
    while time.monotonic() < deadline:
        try:
            with urllib.request.urlopen(f"{url}/api/health", timeout=2) as resp:
                if resp.status == 200:
                    return True
        except Exception:
            time.sleep(0.3)
    return False


def start_local_api(port: int, env: dict[str, str]) -> subprocess.Popen[str]:
    bin_path = TAURI_DIR / "target" / "debug" / "local_api"
    if bin_path.exists():
        cmd = [str(bin_path), "--port", str(port), "--seed-stress", "1000"]
        cwd = ROOT_DIR
    else:
        cmd = ["cargo", "run", "--bin", "local_api", "--", "--port", str(port), "--seed-stress", "1000"]
        cwd = TAURI_DIR
    return subprocess.Popen(cmd, cwd=str(cwd), env=env, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)


def run_runtime_suites(port: int, env: dict[str, str], iteration: int) -> tuple[int, int, float | None, list[str]]:
    url = f"http://127.0.0.1:{port}"
    passed = 0
    failed = 0
    notes: list[str] = []
    visual_score: float | None = None

    ok_e2e, msg_e2e = run_step(
        "e2e_suite",
        [sys.executable, str(SCRIPTS_DIR / "e2e_suite.py"), "--url", url],
        ROOT_DIR,
        env,
    )
    notes.append(msg_e2e)
    passed += 1 if ok_e2e else 0
    failed += 0 if ok_e2e else 1

    out_dir = ROOT_DIR / "artifacts" / f"visual_iter_{iteration}"
    proc = subprocess.run(
        [sys.executable, str(SCRIPTS_DIR / "visual_critic.py"), "--url", url, "--out-dir", str(out_dir)],
        cwd=str(ROOT_DIR),
        env=env,
        capture_output=True,
        text=True,
        check=False,
    )
    try:
        parsed = json.loads(proc.stdout)
        visual_score = float(parsed.get("score", 0.0))
    except (ValueError, json.JSONDecodeError):
        visual_score = None
    if proc.returncode == 0:
        passed += 1
        notes.append(f"visual_critic: ok (score={visual_score})")
    else:
        failed += 1
        notes.append(f"visual_critic: failed (score={visual_score})")
    return passed, failed, visual_score, notes


def log_run_to_mcp(port: int, payload: dict[str, Any]) -> None:
    rpc = {
        "jsonrpc": "2.0",
        "id": payload["iteration"],
        "method": "tools/call",
        "params": {"name": "log_agent_run", "arguments": payload},
    }
    req = urllib.request.Request(
        f"http://127.0.0.1:{port}/mcp",
        data=json.dumps(rpc).encode("utf-8"),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=5):
            return
    except (urllib.error.URLError, TimeoutError):
        return


def append_report(record: dict[str, Any]) -> None:
    REPORT_PATH.parent.mkdir(parents=True, exist_ok=True)
    if not REPORT_PATH.exists():
        REPORT_PATH.write_text("# CommandDesk Overnight Verification Report\n\n", encoding="utf-8")
    ts = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%SZ")
    line = (
        f"## Iteration {record['iteration']} ({ts}) — **{record['status']}**\n"
        f"- Passed: {record['tests_passed']} | Failed: {record['tests_failed']} | "
        f"Visual: {record['visual_score']} | Duration: {record['duration_ms']}ms\n"
        f"- Summary: {record['summary']}\n\n"
    )
    with REPORT_PATH.open("a", encoding="utf-8") as fh:
        fh.write(line)


def run_one_iteration(iteration: int, port: int) -> dict[str, Any]:
    t0 = time.monotonic()
    with tempfile.TemporaryDirectory(prefix="commanddesk-overnight-") as tmpdir:
        db_path = Path(tmpdir) / "commanddesk.db"
        env = build_env(db_path)
        s_pass, s_fail, notes = run_static_gates(env)
        r_pass, r_fail, visual_score = 0, 0, None
        proc = start_local_api(port, env)
        try:
            if wait_for_server(f"http://127.0.0.1:{port}"):
                r_pass, r_fail, visual_score, r_notes = run_runtime_suites(port, env, iteration)
                notes.extend(r_notes)
                log_payload = {
                    "runner_name": "overnight_runner",
                    "iteration": iteration,
                    "status": "passed" if (s_fail + r_fail) == 0 else "failed",
                    "tests_passed": s_pass + r_pass,
                    "tests_failed": s_fail + r_fail,
                    "visual_score": visual_score,
                    "duration_ms": int((time.monotonic() - t0) * 1000),
                    "summary": "; ".join(notes)[:500],
                }
                log_run_to_mcp(port, log_payload)
            else:
                r_fail += 1
                notes.append("local_api: failed to become healthy on port 4141")
        finally:
            proc.terminate()
            try:
                proc.wait(timeout=5)
            except subprocess.TimeoutExpired:
                proc.kill()

    total_pass = s_pass + r_pass
    total_fail = s_fail + r_fail
    record = {
        "iteration": iteration,
        "status": "passed" if total_fail == 0 else "failed",
        "tests_passed": total_pass,
        "tests_failed": total_fail,
        "visual_score": visual_score,
        "duration_ms": int((time.monotonic() - t0) * 1000),
        "summary": "; ".join(notes),
    }
    append_report(record)
    return record


def main() -> int:
    parser = argparse.ArgumentParser(description="CommandDesk overnight runner")
    parser.add_argument("--max-iterations", type=int, default=12, help="Max iterations (default 12)")
    parser.add_argument("--port", type=int, default=4141, help="local_api port (default 4141)")
    args = parser.parse_args()

    consecutive_green = 0
    last_record: dict[str, Any] = {}
    for idx in range(1, args.max_iterations + 1):
        last_record = run_one_iteration(idx, args.port)
        print(json.dumps(last_record))
        if last_record["status"] == "passed":
            consecutive_green += 1
            if consecutive_green >= 2:
                print("Achieved 2 consecutive 100%-green passes. Stopping early.")
                return 0
        else:
            consecutive_green = 0
    return 0 if last_record.get("status") == "passed" else 1


if __name__ == "__main__":
    sys.exit(main())
