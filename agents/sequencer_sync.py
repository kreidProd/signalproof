"""Outbound sequencer sync with observed-behavior copy guardrails and bounce breaker."""

from __future__ import annotations

from typing import Any

import httpx

from agents.common import assert_observed_copy
from agents.outreach_templates import render_sequence_for_lead
from agents.watchdog import BOUNCE_RATE_LIMIT, should_trip_bounce_breaker


def build_merge_fields(lead: dict[str, Any]) -> dict[str, Any]:
    """Build observed-behavior merge fields and enforce copy guardrails."""
    observed_summary = str(lead.get("observed_summary", "")).strip()
    assert_observed_copy(observed_summary, context="lead.observed_summary")

    fields: dict[str, Any] = {
        "email": lead["contact_email"],
        "first_name": lead.get("contact_name", ""),
        "domain": lead["domain"],
        "platform": lead.get("platform", "unknown"),
        "pre_consent_tracker_count": int(lead.get("pre_consent_tracker_count", 0)),
        "post_optout_tracker_count": int(lead.get("post_optout_tracker_count", 0)),
        "observed_summary": observed_summary,
        "report_url": lead.get("report_url", ""),
    }
    assert_observed_copy(str(fields["platform"]), context="lead.platform")
    for idx, touch in enumerate(render_sequence_for_lead(lead), start=1):
        fields[f"email_subject_{idx}"] = touch["subject"]
        fields[f"email_body_{idx}"] = touch["body"]
    return fields


def _is_sync_eligible(lead: dict[str, Any]) -> bool:
    """Return True if lead is Grade A, enriched, and has a contact email."""
    return (
        lead.get("grade") == "A"
        and lead.get("enrichment_status") == "enriched"
        and bool(lead.get("contact_email"))
    )


def sync_leads(
    leads: list[dict[str, Any]],
    sequencer_url: str,
    api_key: str,
    *,
    bounce_breaker_tripped: bool = False,
    bounce_rate: float = 0.0,
    client: httpx.Client | None = None,
    dry_run: bool = False,
) -> dict[str, Any]:
    """Sync eligible Grade-A leads to outbound sequencer unless bounce breaker tripped."""
    if bounce_breaker_tripped or should_trip_bounce_breaker(bounce_rate, BOUNCE_RATE_LIMIT):
        return {
            "halted": True,
            "reason": "bounce_circuit_breaker",
            "synced": 0,
            "skipped": len(leads),
            "rejected": [],
        }

    synced = 0
    skipped = 0
    rejected: list[dict[str, str]] = []
    http = client or httpx.Client(timeout=10.0)
    try:
        for lead in leads:
            if not _is_sync_eligible(lead):
                skipped += 1
                continue
            try:
                payload = build_merge_fields(lead)
            except ValueError as exc:
                rejected.append({"domain": str(lead.get("domain", "")), "error": str(exc)})
                continue
            if not dry_run:
                resp = http.post(
                    sequencer_url,
                    json=payload,
                    headers={"Authorization": f"Bearer {api_key}"},
                )
                resp.raise_for_status()
            synced += 1
    finally:
        if client is None:
            http.close()

    return {
        "halted": False,
        "synced": synced,
        "skipped": skipped,
        "rejected": rejected,
    }
