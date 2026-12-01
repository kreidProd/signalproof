"""End-to-end launch readiness smoke test against SignalProof (8 checks)."""

from __future__ import annotations

import argparse
import hashlib
import hmac
import json
import os
import re
import shutil
import subprocess
import sys
import time
from pathlib import Path
from typing import Any

import httpx

_REPO_ROOT = str(Path(__file__).resolve().parent.parent)
if _REPO_ROOT not in sys.path:
    sys.path.insert(0, _REPO_ROOT)

from agents.common import validate_observed_copy  # noqa: E402
from agents.outreach_templates import render_sequence_for_lead  # noqa: E402

_SHA256_RE = re.compile(r"\b[0-9a-f]{64}\b")
_SMOKE_EMAIL = "e2e-smoke@signalproof.test"


def sign_stripe_webhook(secret: str, payload: bytes, timestamp: int | None = None) -> str:
    """Compute Stripe-Signature header matching webhooks.rs verify_stripe_signature."""
    ts = str(timestamp or int(time.time()))
    signed_payload = f"{ts}.".encode("utf-8") + payload
    digest = hmac.new(secret.encode("utf-8"), signed_payload, hashlib.sha256).hexdigest()
    return f"t={ts},v1={digest}"


def check_health(client: httpx.Client, base_url: str) -> tuple[str, bool, str]:
    """1. Verify GET /healthz returns HTTP 200 through Caddy."""
    resp = client.get(f"{base_url}/healthz")
    ok = resp.status_code == 200
    return ("1. Health (/healthz)", ok, f"HTTP {resp.status_code}")


def check_ops_auth(client: httpx.Client, base_url: str, ops_token: str) -> tuple[str, bool, str]:
    """2. Verify /api/ops/overview enforces 401 without token and 200 with Bearer token."""
    unauth = client.get(f"{base_url}/api/ops/overview")
    authed = client.get(
        f"{base_url}/api/ops/overview",
        headers={"Authorization": f"Bearer {ops_token}"},
    )
    ok = unauth.status_code == 401 and authed.status_code == 200
    return (
        "2. Ops Auth",
        ok,
        f"unauth={unauth.status_code}, authed={authed.status_code}",
    )


def check_scan_pipeline(
    client: httpx.Client,
    base_url: str,
    domain: str,
    ops_token: str,
    timeout: int,
) -> tuple[str, bool, str, str]:
    """3. Enqueue real domain, poll /api/ops/leads, and verify report_token + copy + scripts."""
    headers = {"Authorization": f"Bearer {ops_token}"}
    enq = client.post(
        f"{base_url}/api/ops/enqueue",
        headers=headers,
        json={"domain": domain, "canonical_url": f"https://{domain}", "vertical": "ecommerce"},
    )
    if enq.status_code not in (200, 201):
        return ("3. Real Scan Pipeline", False, f"enqueue HTTP {enq.status_code}", "")

    deadline = time.time() + timeout
    lead: dict[str, Any] | None = None
    while time.time() < deadline:
        res = client.get(f"{base_url}/api/ops/leads", params={"limit": "50"}, headers=headers)
        if res.status_code == 200:
            for item in res.json():
                if item.get("domain") == domain and item.get("report_token"):
                    lead = item
                    break
        if lead is not None:
            break
        time.sleep(2.0)

    if lead is None:
        return ("3. Real Scan Pipeline", False, f"timed out after {timeout}s", "")

    token = str(lead.get("report_token", ""))
    summary = str(lead.get("observed_summary", ""))
    bad_terms = validate_observed_copy(summary)
    scripts_count = int(lead.get("pci_script_count", 0))
    ok = bool(token) and not bad_terms and scripts_count > 0
    detail = f"grade={lead.get('grade')} scripts={scripts_count} token={token}"
    return ("3. Real Scan Pipeline", ok, detail, token)


def check_teaser_and_paywall(
    client: httpx.Client,
    base_url: str,
    token: str,
) -> tuple[str, bool, str]:
    """4. Verify /r/{token} teaser disclosure, noindex header, and 402 paywall on artifacts."""
    rpt = client.get(f"{base_url}/r/{token}")
    art = client.get(f"{base_url}/r/{token}/artifacts/fix_pack.pdf")
    body = rpt.text
    robots = rpt.headers.get("x-robots-tag", "").lower()
    ok = (
        rpt.status_code == 200
        and "noindex" in robots
        and "nofollow" in robots
        and "[Redacted" in body
        and "$497 One-Time" in body
        and "$249/mo" in body
        and art.status_code == 402
    )
    detail = f"report={rpt.status_code} robots={robots!r} locked_art={art.status_code}"
    return ("4. Teaser & Paywall (402)", ok, detail)


def check_webhook_unlock_and_artifacts(
    client: httpx.Client,
    base_url: str,
    token: str,
    webhook_secret: str,
) -> tuple[str, bool, str]:
    """5. Send HMAC-signed checkout.session.completed webhook and verify PDF + CSV downloads."""
    event_id = f"evt_e2e_smoke_{int(time.time())}"
    payload = json.dumps(
        {
            "id": event_id,
            "type": "checkout.session.completed",
            "data": {
                "object": {
                    "id": f"cs_e2e_{int(time.time())}",
                    "customer": "cus_e2e_smoke",
                    "subscription": "sub_e2e_smoke",
                    "customer_details": {"email": _SMOKE_EMAIL},
                    "amount_total": 49700,
                    "currency": "usd",
                    "metadata": {"report_token": token, "plan_tier": "single_setup_497"},
                }
            },
        }
    ).encode("utf-8")
    sig = sign_stripe_webhook(webhook_secret, payload)
    wh = client.post(
        f"{base_url}/api/webhooks/stripe",
        content=payload,
        headers={"Stripe-Signature": sig, "Content-Type": "application/json"},
    )
    pdf = client.get(f"{base_url}/r/{token}/artifacts/fix_pack.pdf")
    csv_resp = client.get(f"{base_url}/r/{token}/artifacts/pci_script_inventory.csv")
    pdf_ok = (
        pdf.status_code == 200
        and pdf.content.startswith(b"%PDF-1.")
        and b"Grade N/A" not in pdf.content
    )
    csv_ok = csv_resp.status_code == 200 and bool(_SHA256_RE.search(csv_resp.text))
    ok = wh.status_code == 200 and pdf_ok and csv_ok
    detail = (
        f"webhook={wh.status_code} pdf={pdf.status_code}({len(pdf.content)}B) "
        f"csv={csv_resp.status_code}"
    )
    return ("5. Webhook Unlock & Artifacts", ok, detail)


def check_verify_fix(client: httpx.Client, base_url: str, token: str) -> tuple[str, bool, str]:
    """6. Trigger POST /api/verify/{token} and download proof_of_fix.pdf."""
    ver = client.post(f"{base_url}/api/verify/{token}")
    pdf = client.get(f"{base_url}/r/{token}/artifacts/proof_of_fix.pdf")
    ok = ver.status_code == 200 and pdf.status_code == 200 and pdf.content.startswith(b"%PDF-1.")
    detail = f"verify={ver.status_code} proof_pdf={pdf.status_code}({len(pdf.content)}B)"
    return ("6. 1-Click Verify-Fix", ok, detail)


def check_billing_portal(
    client: httpx.Client,
    base_url: str,
    token: str,
) -> tuple[str, bool, str]:
    """7. Exercise POST /api/billing-portal/{token} and verify clean portal_url or 4xx/502."""
    resp = client.post(f"{base_url}/api/billing-portal/{token}")
    if resp.status_code == 200:
        portal_url = str(resp.json().get("portal_url", ""))
        return ("7. 1-Click Cancel Portal", bool(portal_url), f"HTTP 200 url={portal_url[:48]}")
    ok = resp.status_code in (400, 502) and "error" in resp.text
    return ("7. 1-Click Cancel Portal", ok, f"HTTP {resp.status_code} (handled non-500)")


def check_outreach_dry_run(
    base_url: str,
    ops_token: str,
    seed_file: str,
    token: str,
) -> tuple[str, bool, str]:
    """8. Run scripts/run_outreach.py harvest/outreach --dry-run and validate merge templates."""
    py = sys.executable
    env = {
        **os.environ,
        "SIGNALPROOF_CONTROL_PLANE_URL": base_url,
        "OPS_API_TOKEN": ops_token,
    }
    seed_path = Path(seed_file)
    if seed_path.exists():
        h_proc = subprocess.run(
            [py, "scripts/run_outreach.py", "harvest", "--file", str(seed_path), "--dry-run"],
            capture_output=True,
            text=True,
            env=env,
            check=False,
        )
        if h_proc.returncode != 0:
            return ("8. Outreach Dry-Run", False, f"harvest failed: {h_proc.stderr.strip()}")

    o_proc = subprocess.run(
        [py, "scripts/run_outreach.py", "outreach", "--dry-run"],
        capture_output=True,
        text=True,
        env=env,
        check=False,
    )
    touches = render_sequence_for_lead(
        {
            "domain": "smoke.example.com",
            "platform": "woocommerce",
            "post_optout_tracker_count": 2,
            "pci_script_count": 1,
            "missing_sri_count": 1,
            "report_url": f"{base_url}/r/{token}",
        }
    )
    bad = [
        validate_observed_copy(t["subject"]) or validate_observed_copy(t["body"])
        for t in touches
    ]
    ok = o_proc.returncode == 0 and len(touches) == 3 and not any(bad)
    return ("8. Outreach Dry-Run", ok, o_proc.stdout.strip() or f"exit={o_proc.returncode}")


def cleanup_smoke_rows(database_url: str) -> str:
    """Delete synthetic smoke-test customer, webhook, and revenue rows if psql is available."""
    if not database_url or not shutil.which("psql"):
        return "skipped (no DATABASE_URL or psql)"
    sql = (
        f"UPDATE scans SET customer_id = NULL WHERE customer_id IN "
        f"(SELECT id FROM customers WHERE email = '{_SMOKE_EMAIL}'); "
        f"DELETE FROM revenue_ledger WHERE customer_email = '{_SMOKE_EMAIL}'; "
        "DELETE FROM webhook_events WHERE event_id LIKE 'evt_e2e_smoke_%'; "
        f"DELETE FROM customers WHERE email = '{_SMOKE_EMAIL}';"
    )
    proc = subprocess.run(
        ["psql", database_url, "-c", sql],
        capture_output=True,
        text=True,
        check=False,
    )
    return "cleaned" if proc.returncode == 0 else f"cleanup_err={proc.returncode}"


def build_parser() -> argparse.ArgumentParser:
    """Build CLI argument parser for e2e_smoke_test."""
    p = argparse.ArgumentParser(description="Run 8-point SignalProof E2E smoke test")
    p.add_argument("--base-url", default="http://127.0.0.1:18090", help="Target SignalProof URL")
    p.add_argument("--domain", default="www.allbirds.com", help="Real domain for live scan")
    p.add_argument("--ops-token", default=os.getenv("OPS_API_TOKEN", ""), help="Bearer ops token")
    p.add_argument(
        "--webhook-secret",
        default=os.getenv("STRIPE_WEBHOOK_SECRET") or "whsec_e2e_smoke_secret",
        help="Stripe webhook signing secret",
    )
    p.add_argument("--database-url", default=os.getenv("DATABASE_URL", ""), help="Postgres DSN")
    p.add_argument("--seed-file", default="seed_domains.txt", help="Optional seed domains file")
    p.add_argument("--timeout", type=int, default=90, help="Scan poll timeout seconds")
    return p


def main(argv: list[str] | None = None) -> int:
    """Execute all 8 E2E checks and print Morning Readiness Scorecard."""
    args = build_parser().parse_args(argv)
    base_url = args.base_url.rstrip("/")
    results: list[tuple[str, bool, str]] = []

    with httpx.Client(timeout=45.0) as client:
        results.append(check_health(client, base_url))
        results.append(check_ops_auth(client, base_url, args.ops_token))
        name, ok, detail, token = check_scan_pipeline(
            client, base_url, args.domain, args.ops_token, args.timeout
        )
        results.append((name, ok, detail))
        if token:
            results.append(check_teaser_and_paywall(client, base_url, token))
            results.append(
                check_webhook_unlock_and_artifacts(client, base_url, token, args.webhook_secret)
            )
            results.append(check_verify_fix(client, base_url, token))
            results.append(check_billing_portal(client, base_url, token))
        else:
            for label in (
                "4. Teaser & Paywall (402)",
                "5. Webhook Unlock & Artifacts",
                "6. 1-Click Verify-Fix",
                "7. 1-Click Cancel Portal",
            ):
                results.append((label, False, "skipped (no report_token)"))
        results.append(
            check_outreach_dry_run(base_url, args.ops_token, args.seed_file, token or "rpt_none")
        )

    cleanup_status = cleanup_smoke_rows(args.database_url)
    print("\n=== SignalProof Morning Readiness Scorecard ===")
    for label, passed, info in results:
        badge = "PASS" if passed else "FAIL"
        print(f"[{badge}] {label:<32} {info}")
    print(f"Cleanup: {cleanup_status}")
    return 0 if all(passed for _, passed, _ in results) else 1


if __name__ == "__main__":
    sys.exit(main())
