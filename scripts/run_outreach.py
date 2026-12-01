"""CLI runner for SignalProof domain harvesting and Grade-A outreach."""

from __future__ import annotations

import argparse
import csv
import os
import sys
from pathlib import Path
from typing import Any

import httpx

_REPO_ROOT = str(Path(__file__).resolve().parent.parent)
if _REPO_ROOT not in sys.path:
    sys.path.insert(0, _REPO_ROOT)

from agents.common import report_agent_heartbeat  # noqa: E402
from agents.harvester import harvest_and_enqueue  # noqa: E402
from agents.sequencer_sync import sync_leads  # noqa: E402
from agents.treg_enricher import enrich_target  # noqa: E402


def load_domains_from_file(path: str | Path) -> list[str]:
    """Load domain entries from a .txt (line-delimited) or .csv file."""
    file_path = Path(path)
    raw_lines = file_path.read_text(encoding="utf-8").splitlines()
    if file_path.suffix.lower() == ".csv":
        return _load_domains_from_csv(raw_lines)
    return [
        line.strip()
        for line in raw_lines
        if line.strip() and not line.strip().startswith("#")
    ]


def _load_domains_from_csv(raw_lines: list[str]) -> list[str]:
    rows = list(csv.reader(raw_lines))
    if not rows:
        return []
    header = [col.strip().lower() for col in rows[0]]
    col_idx = header.index("domain") if "domain" in header else 0
    has_header = "domain" in header or any("domain" in col or "url" in col for col in header)
    data_rows = rows[1:] if has_header else rows
    domains: list[str] = []
    for row in data_rows:
        if len(row) > col_idx and row[col_idx].strip():
            domains.append(row[col_idx].strip())
    return domains


def _ops_headers(ops_token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {ops_token}"} if ops_token else {}


def run_harvest(
    file_path: str | Path,
    control_plane_url: str,
    *,
    ops_token: str = "",
    dry_run: bool = False,
    client: httpx.Client | None = None,
) -> dict[str, Any]:
    """Load domains from file, enqueue them via harvester, and post heartbeat."""
    domains = load_domains_from_file(file_path)
    results = harvest_and_enqueue(
        domains,
        control_plane_url,
        ops_token=ops_token,
        client=client,
        dry_run=dry_run,
    )
    heartbeat = report_agent_heartbeat(
        control_plane_url,
        agent_name="harvester",
        agent_kind="revenue",
        status="idle",
        current_task=f"Harvested {len(results)} domain(s) from {Path(file_path).name}",
        current_step="harvest_complete",
        progress_pct=100,
        ops_token=ops_token or None,
        client=client,
        dry_run=dry_run,
    )
    return {"count": len(results), "results": results, "heartbeat": heartbeat}


def _post_outreach_update(
    http: httpx.Client,
    base_url: str,
    target_id: str,
    payload: dict[str, Any],
    headers: dict[str, str],
) -> None:
    resp = http.post(
        f"{base_url}/api/ops/targets/{target_id}/outreach",
        json=payload,
        headers=headers,
    )
    resp.raise_for_status()


def _enrich_lead_if_needed(
    http: httpx.Client,
    base_url: str,
    lead: dict[str, Any],
    *,
    treg_api_key: str,
    ops_headers: dict[str, str],
    dry_run: bool,
) -> bool:
    if lead.get("enrichment_status") == "enriched" and lead.get("contact_email"):
        return False
    outcome = enrich_target(lead, treg_api_key, client=http, dry_run=dry_run)
    if outcome.get("status") != "enriched":
        return False
    lead["enrichment_status"] = "enriched"
    lead["contact_email"] = outcome.get("contact_email")
    lead["contact_name"] = outcome.get("contact_name")
    lead["contact_title"] = outcome.get("contact_title")
    if not dry_run:
        _post_outreach_update(
            http,
            base_url,
            str(lead["target_id"]),
            {
                "enrichment_status": "enriched",
                "contact_email": lead["contact_email"],
                "contact_name": lead["contact_name"],
                "contact_title": lead["contact_title"],
            },
            ops_headers,
        )
    return True


def run_outreach(
    control_plane_url: str,
    *,
    ops_token: str = "",
    treg_api_key: str = "",
    sequencer_url: str = "",
    sequencer_api_key: str = "",
    limit: int = 100,
    bounce_rate: float = 0.0,
    dry_run: bool = False,
    client: httpx.Client | None = None,
) -> dict[str, Any]:
    """Fetch Grade-A leads, enrich via treg.to, sync to sequencer, and persist state."""
    base_url = control_plane_url.rstrip("/")
    headers = _ops_headers(ops_token)
    http = client or httpx.Client(timeout=15.0)
    enriched_count = 0
    try:
        leads_resp = http.get(
            f"{base_url}/api/ops/leads",
            params={"grade": "A", "limit": str(limit)},
            headers=headers,
        )
        leads_resp.raise_for_status()
        leads: list[dict[str, Any]] = list(leads_resp.json())

        for lead in leads:
            if _enrich_lead_if_needed(
                http,
                base_url,
                lead,
                treg_api_key=treg_api_key,
                ops_headers=headers,
                dry_run=dry_run,
            ):
                enriched_count += 1

        unsynced = [lead for lead in leads if lead.get("sequencer_status") != "synced"]
        sync_res = sync_leads(
            unsynced,
            sequencer_url,
            sequencer_api_key,
            bounce_rate=bounce_rate,
            client=http,
            dry_run=dry_run,
        )
        if not sync_res.get("halted") and not dry_run:
            for lead in unsynced:
                if lead.get("enrichment_status") == "enriched" and lead.get("contact_email"):
                    _post_outreach_update(
                        http,
                        base_url,
                        str(lead["target_id"]),
                        {"sequencer_status": "synced"},
                        headers,
                    )

        heartbeat = report_agent_heartbeat(
            base_url,
            agent_name="outreach_runner",
            agent_kind="revenue",
            status="blocked" if sync_res.get("halted") else "idle",
            current_task=(
                f"Enriched {enriched_count}, synced {sync_res.get('synced', 0)} Grade-A lead(s)"
            ),
            current_step="outreach_complete",
            progress_pct=100,
            ops_token=ops_token or None,
            client=http,
            dry_run=dry_run,
        )
        return {
            "leads_fetched": len(leads),
            "enriched": enriched_count,
            "sync": sync_res,
            "heartbeat": heartbeat,
        }
    finally:
        if client is None:
            http.close()


def build_parser() -> argparse.ArgumentParser:
    """Build CLI argument parser for run_outreach."""
    parser = argparse.ArgumentParser(description="SignalProof harvest & outreach CLI runner")
    sub = parser.add_subparsers(dest="command", required=True)

    harvest_p = sub.add_parser("harvest", help="Harvest domains from .txt or .csv file")
    harvest_p.add_argument("--file", required=True, help="Path to domains .txt or .csv")
    harvest_p.add_argument("--dry-run", action="store_true", help="Do not post to control-plane")

    outreach_p = sub.add_parser("outreach", help="Enrich Grade-A leads and sync to sequencer")
    outreach_p.add_argument("--limit", type=int, default=100, help="Max Grade-A leads to fetch")
    outreach_p.add_argument("--bounce-rate", type=float, default=0.0, help="Current bounce rate")
    outreach_p.add_argument("--dry-run", action="store_true", help="Do not mutate or send")
    return parser


def main(argv: list[str] | None = None) -> int:
    """CLI entrypoint for harvest and outreach subcommands."""
    args = build_parser().parse_args(argv)
    base_url = (
        os.getenv("SIGNALPROOF_CONTROL_PLANE_URL")
        or os.getenv("PUBLIC_BASE_URL")
        or "http://127.0.0.1:18080"
    )
    ops_token = os.getenv("OPS_API_TOKEN", "")
    if args.command == "harvest":
        res = run_harvest(args.file, base_url, ops_token=ops_token, dry_run=args.dry_run)
        print(f"harvested={res['count']}")
        return 0

    res = run_outreach(
        base_url,
        ops_token=ops_token,
        treg_api_key=os.getenv("TREG_API_KEY", ""),
        sequencer_url=os.getenv("SEQUENCER_WEBHOOK_URL", ""),
        sequencer_api_key=os.getenv("SEQUENCER_API_KEY", ""),
        limit=args.limit,
        bounce_rate=args.bounce_rate,
        dry_run=args.dry_run,
    )
    print(
        f"fetched={res['leads_fetched']} enriched={res['enriched']} "
        f"synced={res['sync']['synced']}"
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
