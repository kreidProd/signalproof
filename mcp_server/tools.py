"""SignalProof MCP tool schemas and execution handlers."""

from __future__ import annotations

from dataclasses import asdict
from typing import Any, Callable

import httpx

from agents.common import validate_observed_copy
from agents.reinvest_tracker import compute_net_cash, resolve_scaling_tier
from agents.watchdog import WatchdogConfig, WatchdogState, run_watchdog_cycle
from mcp_server.config import McpConfig

TOOL_DEFINITIONS: list[dict[str, Any]] = [
    {
        "name": "signalproof_health",
        "description": "Probe SignalProof control-plane and Playwright sidecar /healthz endpoints.",
        "inputSchema": {"type": "object", "properties": {}, "additionalProperties": False},
    },
    {
        "name": "signalproof_ops_overview",
        "description": "Fetch Founder /ops pipeline, queue, and scan grade summary.",
        "inputSchema": {"type": "object", "properties": {}, "additionalProperties": False},
    },
    {
        "name": "signalproof_list_targets",
        "description": "List recent scan targets from SignalProof control-plane.",
        "inputSchema": {
            "type": "object",
            "properties": {"limit": {"type": "integer", "minimum": 1, "maximum": 500}},
            "additionalProperties": False,
        },
    },
    {
        "name": "signalproof_enqueue_scan",
        "description": "Enqueue a target domain into the SignalProof SKIP LOCKED scan queue.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "domain": {"type": "string"},
                "canonical_url": {"type": "string"},
                "vertical": {"type": "string", "enum": ["ecommerce", "health_wellness"]},
                "health_data_mode": {"type": "boolean"},
            },
            "required": ["domain"],
            "additionalProperties": False,
        },
    },
    {
        "name": "signalproof_list_agent_events",
        "description": "List recent autonomous agent and watchdog events.",
        "inputSchema": {
            "type": "object",
            "properties": {"limit": {"type": "integer", "minimum": 1, "maximum": 500}},
            "additionalProperties": False,
        },
    },
    {
        "name": "signalproof_scan_now",
        "description": "Run a live Playwright sidecar scan against a URL and return findings.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "url": {"type": "string"},
                "domain": {"type": "string"},
                "health_data_mode": {"type": "boolean"},
                "proxy_url": {"type": "string"},
                "include_screenshots": {"type": "boolean"},
            },
            "required": ["url", "domain"],
            "additionalProperties": False,
        },
    },
    {
        "name": "signalproof_verify_fix",
        "description": "Trigger 1-click Verify-Fix re-scan and Proof-of-Fix PDF for a token.",
        "inputSchema": {
            "type": "object",
            "properties": {"report_token": {"type": "string"}},
            "required": ["report_token"],
            "additionalProperties": False,
        },
    },
    {
        "name": "signalproof_portal_portfolio",
        "description": "Fetch the $499/mo 15-Site Agency Portal portfolio.",
        "inputSchema": {
            "type": "object",
            "properties": {"portal_token": {"type": "string"}},
            "additionalProperties": False,
        },
    },
    {
        "name": "signalproof_portal_add_domain",
        "description": "Add a monitored client domain to the Agency Portal (15-domain cap).",
        "inputSchema": {
            "type": "object",
            "properties": {
                "domain": {"type": "string"},
                "canonical_url": {"type": "string"},
                "platform": {"type": "string"},
                "portal_token": {"type": "string"},
            },
            "required": ["domain"],
            "additionalProperties": False,
        },
    },
    {
        "name": "signalproof_reinvest_status",
        "description": "Calculate net cash collected and auto-scaling tier progress.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "setup_count": {"type": "integer", "minimum": 0},
                "monitor_count": {"type": "integer", "minimum": 0},
                "agency_count": {"type": "integer", "minimum": 0},
                "infra_cost_usd": {"type": "number", "minimum": 0},
                "api_cost_usd": {"type": "number", "minimum": 0},
            },
            "required": ["setup_count", "monitor_count", "agency_count"],
            "additionalProperties": False,
        },
    },
    {
        "name": "signalproof_watchdog_check",
        "description": "Run a single SignalProof watchdog health/RAM/bounce check cycle.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "dry_run": {"type": "boolean"},
                "bounce_rate": {"type": "number", "minimum": 0},
                "proxy_blocked": {"type": "boolean"},
            },
            "additionalProperties": False,
        },
    },
    {
        "name": "signalproof_validate_copy",
        "description": "Check copy against SignalProof's observed-behavior-only legal guardrail.",
        "inputSchema": {
            "type": "object",
            "properties": {"text": {"type": "string"}},
            "required": ["text"],
            "additionalProperties": False,
        },
    },
    {
        "name": "signalproof_ops_dashboard",
        "description": "Fetch Founder /ops dashboard (revenue, agents, controls, Stripe ledger).",
        "inputSchema": {"type": "object", "properties": {}, "additionalProperties": False},
    },
    {
        "name": "signalproof_report_agent_progress",
        "description": "Report live agent heartbeat and progress to /api/ops/agents/heartbeat.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "agent_name": {"type": "string"},
                "agent_kind": {"type": "string", "enum": ["build", "revenue"]},
                "status": {
                    "type": "string",
                    "enum": ["running", "idle", "blocked", "completed", "failed", "paused"],
                },
                "current_task": {"type": "string"},
                "current_step": {"type": "string"},
                "progress_pct": {"type": "integer", "minimum": 0, "maximum": 100},
                "repo_or_domain": {"type": "string"},
                "session_id": {"type": "string"},
                "error_message": {"type": "string"},
            },
            "required": ["agent_name", "agent_kind", "status", "current_task"],
            "additionalProperties": False,
        },
    },
    {
        "name": "signalproof_control_agent",
        "description": "Pause/resume an agent or reset the bounce breaker.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "agent_name": {"type": "string"},
                "paused": {"type": "boolean"},
                "reset_bounce_breaker": {"type": "boolean"},
            },
            "required": ["agent_name"],
            "additionalProperties": False,
        },
    },
]


def _ops_headers(cfg: McpConfig) -> dict[str, str]:
    headers = {"Content-Type": "application/json"}
    if cfg.ops_token:
        headers["Authorization"] = f"Bearer {cfg.ops_token}"
    return headers


def _portal_headers(cfg: McpConfig, args: dict[str, Any]) -> dict[str, str]:
    token = str(args.get("portal_token") or cfg.portal_token).strip()
    if not token:
        raise ValueError("portal_token argument or SIGNALPROOF_PORTAL_TOKEN is required")
    return {"Content-Type": "application/json", "Authorization": f"Bearer {token}"}


def _probe_health(client: httpx.Client, url: str) -> dict[str, Any]:
    try:
        resp = client.get(url, timeout=5.0)
        is_json = resp.headers.get("content-type", "").startswith("application/json")
        body = resp.json() if is_json else resp.text
        return {"ok": resp.status_code == 200, "status_code": resp.status_code, "body": body}
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


def _handle_health(client: httpx.Client, cfg: McpConfig, _args: dict[str, Any]) -> dict[str, Any]:
    return {
        "control_plane": _probe_health(client, f"{cfg.control_plane_url}/healthz"),
        "sidecar": _probe_health(client, f"{cfg.sidecar_url}/healthz"),
    }


def _handle_ops_overview(
    client: httpx.Client, cfg: McpConfig, _args: dict[str, Any]
) -> dict[str, Any]:
    resp = client.get(
        f"{cfg.control_plane_url}/api/ops/overview",
        headers=_ops_headers(cfg),
        timeout=10.0,
    )
    resp.raise_for_status()
    return resp.json()


def _handle_list_targets(
    client: httpx.Client, cfg: McpConfig, args: dict[str, Any]
) -> dict[str, Any]:
    limit = int(args.get("limit", 50))
    resp = client.get(
        f"{cfg.control_plane_url}/api/ops/targets",
        params={"limit": limit},
        headers=_ops_headers(cfg),
        timeout=10.0,
    )
    resp.raise_for_status()
    return {"targets": resp.json()}


def _handle_enqueue_scan(
    client: httpx.Client, cfg: McpConfig, args: dict[str, Any]
) -> dict[str, Any]:
    keys = ("domain", "canonical_url", "vertical", "health_data_mode")
    payload = {k: args[k] for k in keys if k in args}
    resp = client.post(
        f"{cfg.control_plane_url}/api/ops/targets",
        headers=_ops_headers(cfg),
        json=payload,
        timeout=10.0,
    )
    resp.raise_for_status()
    return resp.json()


def _handle_list_agent_events(
    client: httpx.Client, cfg: McpConfig, args: dict[str, Any]
) -> dict[str, Any]:
    limit = int(args.get("limit", 50))
    resp = client.get(
        f"{cfg.control_plane_url}/api/ops/agents",
        params={"limit": limit},
        headers=_ops_headers(cfg),
        timeout=10.0,
    )
    resp.raise_for_status()
    return {"events": resp.json()}


def _handle_scan_now(
    client: httpx.Client, cfg: McpConfig, args: dict[str, Any]
) -> dict[str, Any]:
    headers = {"Content-Type": "application/json"}
    if cfg.sidecar_secret:
        headers["x-sidecar-secret"] = cfg.sidecar_secret
    payload = {
        "url": args["url"],
        "domain": args["domain"],
        "health_data_mode": bool(args.get("health_data_mode", False)),
        "proxy_url": args.get("proxy_url"),
    }
    resp = client.post(f"{cfg.sidecar_url}/scan", headers=headers, json=payload, timeout=50.0)
    resp.raise_for_status()
    data = resp.json()
    if not args.get("include_screenshots", False):
        data.pop("before_screenshot_b64", None)
        data.pop("after_screenshot_b64", None)
    return data


def _handle_verify_fix(
    client: httpx.Client, cfg: McpConfig, args: dict[str, Any]
) -> dict[str, Any]:
    token = str(args["report_token"]).strip()
    resp = client.post(f"{cfg.control_plane_url}/api/verify/{token}", timeout=50.0)
    resp.raise_for_status()
    return resp.json()


def _handle_portal_portfolio(
    client: httpx.Client, cfg: McpConfig, args: dict[str, Any]
) -> dict[str, Any]:
    resp = client.get(
        f"{cfg.control_plane_url}/api/portal/portfolio",
        headers=_portal_headers(cfg, args),
        timeout=10.0,
    )
    resp.raise_for_status()
    return resp.json()


def _handle_portal_add_domain(
    client: httpx.Client, cfg: McpConfig, args: dict[str, Any]
) -> dict[str, Any]:
    payload = {k: args[k] for k in ("domain", "canonical_url", "platform") if k in args}
    resp = client.post(
        f"{cfg.control_plane_url}/api/portal/domains",
        headers=_portal_headers(cfg, args),
        json=payload,
        timeout=10.0,
    )
    resp.raise_for_status()
    return resp.json()


def _handle_reinvest_status(
    _client: httpx.Client, _cfg: McpConfig, args: dict[str, Any]
) -> dict[str, Any]:
    fin = compute_net_cash(
        setup_count=int(args["setup_count"]),
        monitor_count=int(args["monitor_count"]),
        agency_count=int(args["agency_count"]),
        infra_cost_usd=float(args.get("infra_cost_usd", 0.0)),
        api_cost_usd=float(args.get("api_cost_usd", 0.0)),
    )
    tier = resolve_scaling_tier(fin["net_cash_usd"])
    return {
        **fin,
        "current_tier": asdict(tier["current_tier"]),
        "next_tier": asdict(tier["next_tier"]) if tier["next_tier"] else None,
        "progress_pct": tier["progress_pct"],
    }


def _handle_watchdog_check(
    client: httpx.Client, cfg: McpConfig, args: dict[str, Any]
) -> dict[str, Any]:
    wd_cfg = WatchdogConfig(
        sidecar_health_url=f"{cfg.sidecar_url}/healthz",
        control_plane_url=cfg.control_plane_url,
        dry_run=bool(args.get("dry_run", True)),
    )
    return run_watchdog_cycle(
        wd_cfg,
        WatchdogState(),
        client=client,
        bounce_rate=float(args.get("bounce_rate", 0.0)),
        proxy_blocked=bool(args.get("proxy_blocked", False)),
    )


def _handle_validate_copy(
    _client: httpx.Client, _cfg: McpConfig, args: dict[str, Any]
) -> dict[str, Any]:
    violations = validate_observed_copy(str(args["text"]))
    return {"valid": len(violations) == 0, "forbidden_terms": violations}


def _handle_ops_dashboard(
    client: httpx.Client, cfg: McpConfig, _args: dict[str, Any]
) -> dict[str, Any]:
    resp = client.get(
        f"{cfg.control_plane_url}/api/ops/dashboard",
        headers=_ops_headers(cfg),
        timeout=10.0,
    )
    resp.raise_for_status()
    return resp.json()


def _handle_report_agent_progress(
    client: httpx.Client, cfg: McpConfig, args: dict[str, Any]
) -> dict[str, Any]:
    keys = (
        "agent_name",
        "agent_kind",
        "status",
        "current_task",
        "current_step",
        "progress_pct",
        "repo_or_domain",
        "session_id",
        "error_message",
    )
    payload = {k: args[k] for k in keys if k in args}
    resp = client.post(
        f"{cfg.control_plane_url}/api/ops/agents/heartbeat",
        headers=_ops_headers(cfg),
        json=payload,
        timeout=10.0,
    )
    resp.raise_for_status()
    return resp.json()


def _handle_control_agent(
    client: httpx.Client, cfg: McpConfig, args: dict[str, Any]
) -> dict[str, Any]:
    agent_name = str(args["agent_name"]).strip()
    payload = {k: bool(args[k]) for k in ("paused", "reset_bounce_breaker") if k in args}
    resp = client.post(
        f"{cfg.control_plane_url}/api/ops/agents/{agent_name}/control",
        headers=_ops_headers(cfg),
        json=payload,
        timeout=10.0,
    )
    resp.raise_for_status()
    return resp.json()


ToolHandler = Callable[[httpx.Client, McpConfig, dict[str, Any]], dict[str, Any]]

_TOOL_HANDLERS: dict[str, ToolHandler] = {
    "signalproof_health": _handle_health,
    "signalproof_ops_overview": _handle_ops_overview,
    "signalproof_list_targets": _handle_list_targets,
    "signalproof_enqueue_scan": _handle_enqueue_scan,
    "signalproof_list_agent_events": _handle_list_agent_events,
    "signalproof_scan_now": _handle_scan_now,
    "signalproof_verify_fix": _handle_verify_fix,
    "signalproof_portal_portfolio": _handle_portal_portfolio,
    "signalproof_portal_add_domain": _handle_portal_add_domain,
    "signalproof_reinvest_status": _handle_reinvest_status,
    "signalproof_watchdog_check": _handle_watchdog_check,
    "signalproof_validate_copy": _handle_validate_copy,
    "signalproof_ops_dashboard": _handle_ops_dashboard,
    "signalproof_report_agent_progress": _handle_report_agent_progress,
    "signalproof_control_agent": _handle_control_agent,
}


def call_tool(
    name: str,
    arguments: dict[str, Any] | None,
    cfg: McpConfig,
    client: httpx.Client,
) -> dict[str, Any]:
    """Execute a registered SignalProof MCP tool by name."""
    handler = _TOOL_HANDLERS.get(name)
    if handler is None:
        raise KeyError(f"Unknown tool: {name}")
    return handler(client, cfg, arguments or {})
