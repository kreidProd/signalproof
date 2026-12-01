"""Strict Grade-A-only treg.to contact enricher."""

from __future__ import annotations

from typing import Any

import httpx

TREG_ENRICH_URL = "https://api.treg.to/v1/enrich"


def is_enrichable_grade(grade: str) -> bool:
    """Return True strictly for Grade 'A' targets (skips 'B' and 'Clean')."""
    return grade == "A"


def enrich_target(
    target: dict[str, Any],
    api_key: str,
    *,
    endpoint: str = TREG_ENRICH_URL,
    client: httpx.Client | None = None,
    dry_run: bool = False,
) -> dict[str, Any]:
    """Enrich a single target via treg.to ONLY when grade == 'A'."""
    domain = str(target.get("domain", ""))
    grade = str(target.get("grade", ""))
    if not is_enrichable_grade(grade):
        return {
            "domain": domain,
            "grade": grade,
            "status": "skipped",
            "reason": "grade_not_a",
            "api_called": False,
        }

    if dry_run:
        return {
            "domain": domain,
            "grade": grade,
            "status": "dry_run",
            "api_called": False,
        }

    http = client or httpx.Client(timeout=10.0)
    try:
        resp = http.post(
            endpoint,
            json={"domain": domain},
            headers={"Authorization": f"Bearer {api_key}"},
        )
        resp.raise_for_status()
        data = resp.json()
        return {
            "domain": domain,
            "grade": grade,
            "status": "enriched",
            "api_called": True,
            "contact_email": data.get("email"),
            "contact_name": data.get("name"),
            "contact_title": data.get("title"),
        }
    finally:
        if client is None:
            http.close()


def enrich_batch(
    targets: list[dict[str, Any]],
    api_key: str,
    *,
    endpoint: str = TREG_ENRICH_URL,
    client: httpx.Client | None = None,
    dry_run: bool = False,
) -> dict[str, Any]:
    """Enrich a batch of targets, guaranteeing zero treg.to API calls for B/Clean."""
    results: list[dict[str, Any]] = []
    enriched = 0
    skipped = 0

    for target in targets:
        outcome = enrich_target(
            target,
            api_key,
            endpoint=endpoint,
            client=client,
            dry_run=dry_run,
        )
        results.append(outcome)
        if outcome["status"] == "enriched":
            enriched += 1
        elif outcome["status"] == "skipped":
            skipped += 1

    return {
        "total": len(targets),
        "enriched": enriched,
        "skipped": skipped,
        "results": results,
    }
