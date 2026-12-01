"""Configuration loader for SignalProof MCP server (reads env and optional repo .env)."""

from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent


def _read_dotenv(dotenv_path: Path) -> dict[str, str]:
    """Parse key=value lines from a .env file without mutating os.environ."""
    if not dotenv_path.exists():
        return {}
    parsed: dict[str, str] = {}
    for raw_line in dotenv_path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, val = line.split("=", 1)
        parsed[key.strip()] = val.strip().strip('"').strip("'")
    return parsed


def _get_setting(env_key: str, dotenv: dict[str, str], default: str, *alt_keys: str) -> str:
    for key in (env_key, *alt_keys):
        if key in os.environ and os.environ[key].strip():
            return os.environ[key].strip()
    for key in (env_key, *alt_keys):
        if key in dotenv and dotenv[key].strip():
            return dotenv[key].strip()
    return default


@dataclass(frozen=True)
class McpConfig:
    """Runtime endpoints and tokens for SignalProof MCP."""

    control_plane_url: str
    sidecar_url: str
    ops_token: str
    portal_token: str
    sidecar_secret: str


def load_config(repo_root: Path | None = None) -> McpConfig:
    """Load SignalProof MCP config from environment variables with .env fallback."""
    root = repo_root or REPO_ROOT
    dotenv = _read_dotenv(root / ".env")
    return McpConfig(
        control_plane_url=_get_setting(
            "SIGNALPROOF_CONTROL_PLANE_URL",
            dotenv,
            "http://127.0.0.1:18080",
            "PUBLIC_BASE_URL",
            "CONTROL_PLANE_URL",
        ).rstrip("/"),
        sidecar_url=_get_setting(
            "SIGNALPROOF_SIDECAR_URL",
            dotenv,
            "http://127.0.0.1:18001",
            "SIDECAR_URL",
        ).rstrip("/"),
        ops_token=_get_setting(
            "SIGNALPROOF_OPS_TOKEN",
            dotenv,
            "ops-dev-token-change-me",
            "OPS_API_TOKEN",
        ),
        portal_token=_get_setting("SIGNALPROOF_PORTAL_TOKEN", dotenv, ""),
        sidecar_secret=_get_setting(
            "SIGNALPROOF_SIDECAR_SECRET",
            dotenv,
            "dev-sidecar-secret-change-me",
            "SIDECAR_SHARED_SECRET",
        ),
    )
