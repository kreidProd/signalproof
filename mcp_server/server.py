"""JSON-RPC 2.0 stdio MCP server entrypoint for SignalProof."""

from __future__ import annotations

import json
import sys
from typing import Any, TextIO

import httpx

from mcp_server.config import McpConfig, load_config
from mcp_server.tools import TOOL_DEFINITIONS, call_tool

PROTOCOL_VERSION = "2024-11-05"
SERVER_INFO = {"name": "signalproof", "version": "0.1.0"}


def _ok_response(req_id: Any, result: dict[str, Any]) -> dict[str, Any]:
    return {"jsonrpc": "2.0", "id": req_id, "result": result}


def _err_response(req_id: Any, code: int, message: str) -> dict[str, Any]:
    return {"jsonrpc": "2.0", "id": req_id, "error": {"code": code, "message": message}}


def handle_rpc_message(
    msg: dict[str, Any],
    cfg: McpConfig,
    client: httpx.Client,
) -> dict[str, Any] | None:
    """Process a single JSON-RPC 2.0 request or notification."""
    method = msg.get("method")
    req_id = msg.get("id")

    if method == "notifications/initialized" or req_id is None:
        return None
    if method == "initialize":
        return _ok_response(
            req_id,
            {
                "protocolVersion": PROTOCOL_VERSION,
                "capabilities": {"tools": {"listChanged": False}},
                "serverInfo": SERVER_INFO,
            },
        )
    if method == "ping":
        return _ok_response(req_id, {})
    if method == "tools/list":
        return _ok_response(req_id, {"tools": TOOL_DEFINITIONS})
    if method == "tools/call":
        return _dispatch_tool_call(req_id, msg.get("params") or {}, cfg, client)
    return _err_response(req_id, -32601, f"Method not found: {method}")


def _dispatch_tool_call(
    req_id: Any,
    params: dict[str, Any],
    cfg: McpConfig,
    client: httpx.Client,
) -> dict[str, Any]:
    tool_name = str(params.get("name", ""))
    arguments = params.get("arguments") or {}
    try:
        result = call_tool(tool_name, arguments, cfg, client)
        return _ok_response(
            req_id,
            {
                "content": [{"type": "text", "text": json.dumps(result, indent=2)}],
                "isError": False,
            },
        )
    except Exception as exc:
        return _ok_response(
            req_id,
            {
                "content": [{"type": "text", "text": f"Error: {exc}"}],
                "isError": True,
            },
        )


def serve_stdio(
    stdin: TextIO = sys.stdin,
    stdout: TextIO = sys.stdout,
    cfg: McpConfig | None = None,
) -> int:
    """Run the line-delimited JSON-RPC stdio loop until EOF."""
    active_cfg = cfg or load_config()
    with httpx.Client(timeout=55.0) as client:
        for raw_line in stdin:
            line = raw_line.strip()
            if not line:
                continue
            try:
                msg = json.loads(line)
            except json.JSONDecodeError as exc:
                resp = _err_response(None, -32700, f"Parse error: {exc}")
            else:
                resp = handle_rpc_message(msg, active_cfg, client)
            if resp is not None:
                stdout.write(json.dumps(resp) + "\n")
                stdout.flush()
    return 0


if __name__ == "__main__":
    raise SystemExit(serve_stdio())
