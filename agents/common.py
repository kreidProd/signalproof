"""Shared guardrails and helpers for SignalProof agents."""

from __future__ import annotations

import re
from typing import Any

import httpx

FORBIDDEN_TERMS = re.compile(
    r"\b(illegal|violations?|unlawful|non-compliant|breach\s+of\s+law|hipaa\s+violations?)\b",
    re.IGNORECASE,
)


def validate_observed_copy(text: str) -> list[str]:
    """Return any forbidden legal/violation terms found in observed copy."""
    if not text:
        return []
    return [match.group(0) for match in FORBIDDEN_TERMS.finditer(text)]


def assert_observed_copy(text: str, context: str = "copy") -> str:
    """Raise ValueError if text contains forbidden legal/violation claims."""
    matches = validate_observed_copy(text)
    if matches:
        joined = ", ".join(matches)
        raise ValueError(f"Forbidden term(s) in {context}: {joined}")
    return text


def validate_mapping_copy(fields: dict[str, Any]) -> list[str]:
    """Validate all string values in a mapping and return offending keys."""
    offending: list[str] = []
    for key, value in fields.items():
        if isinstance(value, str) and validate_observed_copy(value):
            offending.append(key)
    return offending


def post_agent_event(
    control_plane_url: str | None,
    agent_name: str,
    severity: str,
    event_type: str,
    message: str,
    metadata: dict[str, Any] | None = None,
    *,
    client: httpx.Client | None = None,
    dry_run: bool = False,
) -> dict[str, Any]:
    """Build and optionally post an agent event to the control-plane API."""
    assert_observed_copy(message, context="agent_event.message")
    payload: dict[str, Any] = {
        "agent_name": agent_name,
        "severity": severity,
        "event_type": event_type,
        "message": message,
        "metadata": metadata or {},
    }
    if dry_run or not control_plane_url:
        return {"posted": False, "dry_run": dry_run, "payload": payload}

    endpoint = f"{control_plane_url.rstrip('/')}/api/ops/agent-events"
    http = client or httpx.Client(timeout=10.0)
    try:
        resp = http.post(endpoint, json=payload)
        resp.raise_for_status()
        return {"posted": True, "status_code": resp.status_code, "payload": payload}
    finally:
        if client is None:
            http.close()


def report_agent_heartbeat(
    control_plane_url: str | None,
    agent_name: str,
    agent_kind: str,
    status: str,
    current_task: str,
    *,
    current_step: str | None = None,
    progress_pct: int | None = None,
    repo_or_domain: str | None = None,
    session_id: str | None = None,
    error_message: str | None = None,
    ops_token: str | None = None,
    client: httpx.Client | None = None,
    dry_run: bool = False,
) -> dict[str, Any]:
    """Post a best-effort agent heartbeat to /api/ops/agents/heartbeat."""
    payload: dict[str, Any] = {
        "agent_name": agent_name,
        "agent_kind": agent_kind,
        "status": status,
        "current_task": current_task,
    }
    optional = {
        "current_step": current_step,
        "progress_pct": progress_pct,
        "repo_or_domain": repo_or_domain,
        "session_id": session_id,
        "error_message": error_message,
    }
    payload.update({k: v for k, v in optional.items() if v is not None})
    if dry_run or not control_plane_url:
        return {"posted": False, "dry_run": dry_run, "payload": payload}

    headers = {"Content-Type": "application/json"}
    if ops_token:
        headers["Authorization"] = f"Bearer {ops_token}"

    endpoint = f"{control_plane_url.rstrip('/')}/api/ops/agents/heartbeat"
    http = client or httpx.Client(timeout=3.0)
    try:
        resp = http.post(endpoint, headers=headers, json=payload)
        resp.raise_for_status()
        return {"posted": True, "status_code": resp.status_code, "payload": payload}
    except Exception as exc:
        return {"posted": False, "error": str(exc), "payload": payload}
    finally:
        if client is None:
            http.close()
