#!/usr/bin/env python3
"""Isolated-temp-copy mutation checker for CommandDesk core logic files."""

from __future__ import annotations

import argparse
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
from dataclasses import dataclass
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent

TS_TARGETS = [
    "src/lib/milestoneDates.ts",
    "src/lib/filterIssues.ts",
    "src/lib/shortcuts.ts",
]
RUST_TARGETS = [
    "src-tauri/src/triage.rs",
]

MUTATION_RULES: list[tuple[str, str, str]] = [
    ("rel_ge_gt", r">=", ">"),
    ("rel_le_lt", r"<=", "<"),
    ("rel_eq3_ne3", r"===", "!=="),
    ("rel_eq2_ne2", r"(?<![=!])==(?!=)", "!="),
    ("arith_14_13", r"\b14\b", "13"),
    ("bool_and_or", r"&&", "||"),
    ("bool_true_false", r"\btrue\b", "false"),
]


@dataclass
class Mutant:
    rel_path: str
    line_no: int
    rule: str
    original: str
    mutated: str


def build_env() -> dict[str, str]:
    env = os.environ.copy()
    cargo_bin = str(Path.home() / ".cargo" / "bin")
    if cargo_bin not in env.get("PATH", ""):
        env["PATH"] = f"{cargo_bin}:{env.get('PATH', '')}"
    return env


def stage_temp_workspace(tmp_dir: Path) -> Path:
    work_dir = tmp_dir / "commanddesk"
    ignore = shutil.ignore_patterns("node_modules", "target", "dist", "artifacts", ".git")
    shutil.copytree(ROOT_DIR, work_dir, ignore=ignore)
    nm_src = ROOT_DIR / "node_modules"
    if nm_src.exists():
        os.symlink(nm_src, work_dir / "node_modules")
    target_src = ROOT_DIR / "src-tauri" / "target"
    if target_src.exists():
        os.symlink(target_src, work_dir / "src-tauri" / "target")
    return work_dir


def is_skip_line(line: str, in_tests: bool) -> bool:
    stripped = line.strip()
    if not stripped or stripped.startswith("//") or stripped.startswith("/*") or stripped.startswith("*"):
        return True
    if "equivalent:" in stripped:
        return True
    if stripped.startswith("import ") or stripped.startswith("use "):
        return True
    return in_tests


def collect_mutants(work_dir: Path, rel_path: str, max_per_file: int) -> list[Mutant]:
    target = work_dir / rel_path
    if not target.exists():
        raise FileNotFoundError(f"Mutation target not found: {rel_path}")
    lines = target.read_text(encoding="utf-8").splitlines()
    mutants: list[Mutant] = []
    in_tests = False
    for idx, line in enumerate(lines, start=1):
        if "#[cfg(test)]" in line:
            in_tests = True
        if is_skip_line(line, in_tests):
            continue
        for rule_name, pattern, replacement in MUTATION_RULES:
            if re.search(pattern, line):
                mutated_line = re.sub(pattern, replacement, line, count=1)
                if mutated_line != line:
                    mutants.append(Mutant(rel_path, idx, rule_name, line, mutated_line))
                    if len(mutants) >= max_per_file:
                        return mutants
    return mutants


def run_test_for_target(work_dir: Path, rel_path: str, env: dict[str, str]) -> bool:
    if rel_path.endswith(".ts"):
        cmd = ["npx", "vitest", "run"]
        cwd = work_dir
    else:
        cmd = ["cargo", "test", "triage"]
        cwd = work_dir / "src-tauri"
    proc = subprocess.run(cmd, cwd=str(cwd), env=env, capture_output=True, text=True, check=False)
    return proc.returncode != 0


def test_mutant(work_dir: Path, mutant: Mutant, env: dict[str, str]) -> bool:
    file_path = work_dir / mutant.rel_path
    original_text = file_path.read_text(encoding="utf-8")
    lines = original_text.splitlines()
    lines[mutant.line_no - 1] = mutant.mutated
    file_path.write_text("\n".join(lines) + "\n", encoding="utf-8")
    try:
        return run_test_for_target(work_dir, mutant.rel_path, env)
    finally:
        file_path.write_text(original_text, encoding="utf-8")


def run_mutation_suite(max_per_file: int) -> dict[str, Any]:
    env = build_env()
    targets = TS_TARGETS + RUST_TARGETS
    killed = 0
    survivors: list[dict[str, Any]] = []

    with tempfile.TemporaryDirectory(prefix="commanddesk-mut-") as tmp:
        work_dir = stage_temp_workspace(Path(tmp))
        all_mutants: list[Mutant] = []
        for rel in targets:
            all_mutants.extend(collect_mutants(work_dir, rel, max_per_file))

        for m in all_mutants:
            if test_mutant(work_dir, m, env):
                killed += 1
            else:
                survivors.append(
                    {
                        "file": m.rel_path,
                        "line": m.line_no,
                        "rule": m.rule,
                        "original": m.original.strip(),
                        "mutated": m.mutated.strip(),
                    }
                )

    return {
        "total_mutants": killed + len(survivors),
        "killed": killed,
        "survived": len(survivors),
        "survivors": survivors,
    }


def main() -> int:
    parser = argparse.ArgumentParser(description="Run targeted mutation checks in isolated temp copy")
    parser.add_argument("--max-per-file", type=int, default=12, help="Max mutants per target file")
    args = parser.parse_args()
    try:
        report = run_mutation_suite(args.max_per_file)
    except FileNotFoundError as exc:
        print(json.dumps({"error": str(exc)}, indent=2), file=sys.stderr)
        return 1
    print(json.dumps(report, indent=2))
    return 1 if report["survived"] > 0 else 0


if __name__ == "__main__":
    sys.exit(main())
