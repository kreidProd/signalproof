"""Unit, stdio subprocess, and registration tests for SignalProof MCP server."""

from __future__ import annotations

import json
import subprocess
from pathlib import Path

import httpx
import pytest

from mcp_server.config import McpConfig, load_config
from mcp_server.server import handle_rpc_message
from mcp_server.tools import TOOL_DEFINITIONS, call_tool
from scripts.register_gemini_mcp import register_in_file


def _cfg() -> McpConfig:
    return McpConfig(
        control_plane_url="http://127.0.0.1:18080",
        sidecar_url="http://127.0.0.1:18001",
        ops_token="ops-test-token",
        portal_token="portal-test-token",
        sidecar_secret="sidecar-test-secret",
    )


def _mock_client(handler) -> httpx.Client:
    return httpx.Client(transport=httpx.MockTransport(handler))


def test_load_config_reads_dotenv_without_mutating_env(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.delenv("SIGNALPROOF_OPS_TOKEN", raising=False)
    monkeypatch.delenv("OPS_API_TOKEN", raising=False)
    (tmp_path / ".env").write_text("OPS_API_TOKEN=from_dotenv_token\n", encoding="utf-8")
    cfg = load_config(repo_root=tmp_path)
    assert cfg.ops_token == "from_dotenv_token"


_MOCK_ROUTES: dict[tuple[str, str], tuple[int, object]] = {
    ("GET", "/healthz"): (200, {"status": "ok"}),
    ("GET", "/api/ops/overview"): (200, {"total_targets": 5, "grade_a_scans": 2}),
    ("GET", "/api/ops/targets"): (200, [{"domain": "shop.example"}]),
    ("POST", "/api/ops/targets"): (201, {"target": {"domain": "shop.example"}}),
    ("GET", "/api/ops/agents"): (200, [{"agent_name": "watchdog"}]),
    ("POST", "/scan"): (
        200,
        {
            "domain": "shop.example",
            "grade": "A",
            "before_screenshot_b64": "SECRET_LARGE_B64",
            "after_screenshot_b64": "SECRET_LARGE_B64",
        },
    ),
    ("POST", "/api/verify/rpt_123"): (200, {"verified": True}),
    ("GET", "/api/portal/portfolio"): (200, {"max_domains": 15, "domains": []}),
    ("POST", "/api/portal/domains"): (201, {"domain": "client.example"}),
    ("GET", "/api/ops/dashboard"): (200, {"agents": [], "ledger": []}),
    ("POST", "/api/ops/agents/heartbeat"): (200, {"ok": True, "agent_name": "fast-coder-b"}),
    ("POST", "/api/ops/agents/watchdog/control"): (200, {"agent_name": "watchdog", "paused": True}),
}


def test_all_http_tools_dispatch_cleanly() -> None:
    seen: list[tuple[str, str]] = []

    def handler(req: httpx.Request) -> httpx.Response:
        key = (req.method, req.url.path)
        seen.append(key)
        if req.url.path.startswith("/api/ops/") and req.url.path != "/api/ops/targets":
            assert req.headers.get("authorization") == "Bearer ops-test-token"
        if req.url.path.startswith("/api/portal/"):
            assert req.headers.get("authorization") == "Bearer portal-test-token"
        status, body = _MOCK_ROUTES.get(key, (404, {"error": "not found"}))
        return httpx.Response(status, json=body)

    cfg = _cfg()
    client = _mock_client(handler)

    assert call_tool("signalproof_health", {}, cfg, client)["control_plane"]["ok"] is True
    assert call_tool("signalproof_ops_overview", {}, cfg, client)["total_targets"] == 5
    assert len(call_tool("signalproof_list_targets", {"limit": 10}, cfg, client)["targets"]) == 1
    enq = call_tool("signalproof_enqueue_scan", {"domain": "shop.example"}, cfg, client)
    assert enq["target"]["domain"] == "shop.example"
    assert len(call_tool("signalproof_list_agent_events", {}, cfg, client)["events"]) == 1

    scan_res = call_tool(
        "signalproof_scan_now",
        {"url": "https://shop.example", "domain": "shop.example"},
        cfg,
        client,
    )
    assert scan_res["grade"] == "A"
    assert "before_screenshot_b64" not in scan_res

    ver = call_tool("signalproof_verify_fix", {"report_token": "rpt_123"}, cfg, client)
    assert ver["verified"] is True
    assert call_tool("signalproof_portal_portfolio", {}, cfg, client)["max_domains"] == 15
    added = call_tool("signalproof_portal_add_domain", {"domain": "client.example"}, cfg, client)
    assert added["domain"] == "client.example"
    assert "agents" in call_tool("signalproof_ops_dashboard", {}, cfg, client)
    hb = call_tool(
        "signalproof_report_agent_progress",
        {
            "agent_name": "fast-coder-b",
            "agent_kind": "build",
            "status": "running",
            "current_task": "Implement PWA",
            "progress_pct": 65,
        },
        cfg,
        client,
    )
    assert hb["ok"] is True
    ctrl = call_tool(
        "signalproof_control_agent",
        {"agent_name": "watchdog", "paused": True, "reset_bounce_breaker": False},
        cfg,
        client,
    )
    assert ctrl["paused"] is True
    assert len(seen) == 13


def test_local_tools_and_rpc_error_handling() -> None:
    cfg = _cfg()
    client = _mock_client(lambda _r: httpx.Response(200, json={"status": "ok"}))

    reinvest = call_tool(
        "signalproof_reinvest_status",
        {"setup_count": 4, "monitor_count": 2, "agency_count": 1},
        cfg,
        client,
    )
    assert reinvest["gross_cash_usd"] == 2985.0
    assert reinvest["current_tier"]["name"] == "traction"

    good_copy = call_tool(
        "signalproof_validate_copy",
        {"text": "4 third-party ad endpoints observed transmitting after Sec-GPC: 1."},
        cfg,
        client,
    )
    assert good_copy["valid"] is True

    bad_copy = call_tool(
        "signalproof_validate_copy",
        {"text": "Illegal HIPAA violations detected"},
        cfg,
        client,
    )
    assert bad_copy["valid"] is False
    assert len(bad_copy["forbidden_terms"]) >= 2

    err_resp = handle_rpc_message(
        {"jsonrpc": "2.0", "id": 99, "method": "tools/call", "params": {"name": "unknown_tool"}},
        cfg,
        client,
    )
    assert err_resp is not None
    assert err_resp["result"]["isError"] is True


def test_stdio_subprocess_handshake_and_tool_call() -> None:
    wrapper = Path(__file__).resolve().parents[2] / "scripts" / "signalproof-mcp"
    requests = "\n".join([
        json.dumps({"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {}}),
        json.dumps({"jsonrpc": "2.0", "method": "notifications/initialized"}),
        json.dumps({"jsonrpc": "2.0", "id": 2, "method": "tools/list"}),
        json.dumps({
            "jsonrpc": "2.0",
            "id": 3,
            "method": "tools/call",
            "params": {
                "name": "signalproof_validate_copy",
                "arguments": {"text": "Observed 2 endpoints transmitting after opt-out."},
            },
        }),
    ]) + "\n"

    proc = subprocess.run(
        [str(wrapper)],
        input=requests,
        capture_output=True,
        text=True,
        timeout=15,
        check=True,
    )
    lines = [json.loads(line) for line in proc.stdout.strip().splitlines()]
    assert len(lines) == 3
    assert lines[0]["result"]["serverInfo"]["name"] == "signalproof"
    assert len(lines[1]["result"]["tools"]) == len(TOOL_DEFINITIONS)
    payload = json.loads(lines[2]["result"]["content"][0]["text"])
    assert payload["valid"] is True


def test_register_in_file_is_idempotent(tmp_path: Path) -> None:
    cfg_file = tmp_path / "mcp_config.json"
    cfg_file.write_text(
        json.dumps({"mcpServers": {"commanddesk": {"command": "/bin/cmd", "args": []}}}),
        encoding="utf-8",
    )
    first = register_in_file(cfg_file, command_path="/opt/signalproof-mcp")
    second = register_in_file(cfg_file, command_path="/opt/signalproof-mcp")
    assert first["keys"] == ["commanddesk", "signalproof"]
    assert second["keys"] == ["commanddesk", "signalproof"]
    parsed = json.loads(cfg_file.read_text(encoding="utf-8"))
    assert parsed["mcpServers"]["commanddesk"]["command"] == "/bin/cmd"
    assert parsed["mcpServers"]["signalproof"]["command"] == "/opt/signalproof-mcp"
