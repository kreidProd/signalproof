"""Mid-market ecommerce & health-wellness domain harvester and scan_jobs enqueuer."""

from __future__ import annotations

import os
import re
from typing import Any
from urllib.parse import urlparse

import httpx

_DOMAIN_RE = re.compile(r"^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9-]{2,})+$")
_HEALTH_KEYWORDS = (
    "health",
    "wellness",
    "clinic",
    "telehealth",
    "pharmacy",
    "supplement",
    "vitamin",
    "therapy",
    "med",
    "care",
    "nutrition",
)


def normalize_domain(raw: str) -> str:
    """Normalize a raw URL or domain string into a canonical lowercase domain."""
    candidate = raw.strip().lower()
    if not candidate:
        raise ValueError("Empty domain")
    if "://" in candidate:
        candidate = urlparse(candidate).netloc or candidate
    candidate = candidate.split("/")[0].split(":")[0]
    if candidate.startswith("www."):
        candidate = candidate[4:]
    if not _DOMAIN_RE.match(candidate):
        raise ValueError(f"Invalid domain: {raw!r}")
    return candidate


def classify_vertical(domain: str, hints: list[str] | None = None) -> str:
    """Classify a domain as 'health_wellness' or 'ecommerce'."""
    haystack = " ".join([domain, *(hints or [])]).lower()
    if any(keyword in haystack for keyword in _HEALTH_KEYWORDS):
        return "health_wellness"
    return "ecommerce"


def build_scan_job_payload(domain: str, vertical: str, priority: int = 0) -> dict[str, Any]:
    """Build a control-plane enqueue payload matching targets + scan_jobs schema."""
    normalized = normalize_domain(domain)
    return {
        "domain": normalized,
        "canonical_url": f"https://{normalized}",
        "vertical": vertical,
        "source": "harvester",
        "priority": priority,
        "health_data_mode": vertical == "health_wellness",
    }


def harvest_and_enqueue(
    domains: list[str],
    control_plane_url: str,
    *,
    ops_token: str | None = None,
    client: httpx.Client | None = None,
    dry_run: bool = False,
    vertical_hints: dict[str, list[str]] | None = None,
    priority: int = 0,
) -> list[dict[str, Any]]:
    """Deduplicate, classify, and enqueue domains into scan_jobs via control-plane."""
    seen: set[str] = set()
    payloads: list[dict[str, Any]] = []
    hints_map = vertical_hints or {}

    for raw in domains:
        normalized = normalize_domain(raw)
        if normalized in seen:
            continue
        seen.add(normalized)
        vertical = classify_vertical(normalized, hints_map.get(normalized))
        payloads.append(build_scan_job_payload(normalized, vertical, priority=priority))

    if dry_run:
        return [{"enqueued": False, "dry_run": True, "payload": p} for p in payloads]

    endpoint = f"{control_plane_url.rstrip('/')}/api/ops/enqueue"
    token = ops_token if ops_token is not None else os.getenv("OPS_API_TOKEN", "")
    headers = {"Authorization": f"Bearer {token}"} if token else {}
    http = client or httpx.Client(timeout=10.0)
    results: list[dict[str, Any]] = []
    try:
        for payload in payloads:
            resp = http.post(endpoint, json=payload, headers=headers)
            resp.raise_for_status()
            results.append({"enqueued": True, "status_code": resp.status_code, "payload": payload})
        return results
    finally:
        if client is None:
            http.close()
