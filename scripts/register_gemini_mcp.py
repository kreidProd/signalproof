"""Idempotent Gemini MCP registration helper for SignalProof."""

from __future__ import annotations

import argparse
import json
from pathlib import Path
from typing import Any

DEFAULT_COMMAND = str(Path(__file__).resolve().parent / "signalproof-mcp")
DEFAULT_CONFIG_PATHS = (
    Path("~/.gemini/antigravity/mcp_config.json").expanduser(),
    Path("~/.gemini/settings.json").expanduser(),
)


def register_in_file(
    config_path: Path,
    server_name: str = "signalproof",
    command_path: str = DEFAULT_COMMAND,
) -> dict[str, Any]:
    """Insert or update the SignalProof MCP entry in a JSON config file."""
    config_path.parent.mkdir(parents=True, exist_ok=True)
    if config_path.exists():
        data = json.loads(config_path.read_text(encoding="utf-8"))
    else:
        data = {}

    servers = data.setdefault("mcpServers", {})
    servers[server_name] = {"command": command_path, "args": []}
    config_path.write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8")
    return {"path": str(config_path), "server": server_name, "keys": sorted(servers.keys())}


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Register SignalProof MCP in Gemini configs")
    parser.add_argument("--config", action="append", dest="configs", default=[])
    parser.add_argument("--command", default=DEFAULT_COMMAND)
    args = parser.parse_args(argv)

    targets = (
        [Path(p).expanduser() for p in args.configs]
        if args.configs
        else list(DEFAULT_CONFIG_PATHS)
    )
    results = [register_in_file(path, command_path=args.command) for path in targets]
    print(json.dumps({"registered": results}, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
