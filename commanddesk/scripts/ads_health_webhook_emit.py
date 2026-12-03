"""Deterministic $0-LLM Google Ads health-change webhook emitter for reboot-ops-vm.

Pulls enabled keyword QS/CTR and RSA Ad Strength from Google Ads API,
compares against the previous local snapshot, and POSTs to CommandDesk
/api/webhooks/ads-health-change.

Default = dry-run (prints payload summary). Pass --emit to POST.
"""

import argparse
import json
import os
import urllib.request
from pathlib import Path

from _client import ga  # noqa: E402


def _fetch_vitals(cid):
    svc = ga()
    kws = []
    for r in svc.search(
        customer_id=cid,
        query="""
        SELECT ad_group_criterion.keyword.text,
               ad_group_criterion.quality_info.quality_score,
               metrics.ctr
        FROM keyword_view
        WHERE segments.date DURING LAST_14_DAYS
          AND campaign.status = 'ENABLED' AND ad_group.status = 'ENABLED'
          AND ad_group_criterion.status = 'ENABLED'
        """,
    ):
        qs = r.ad_group_criterion.quality_info.quality_score
        kws.append({
            "keyword": r.ad_group_criterion.keyword.text,
            "qs": int(qs) if qs else None,
            "ctr_pct": round(float(r.metrics.ctr or 0.0) * 100.0, 2),
            "days_since_edit": 14,
        })

    ads = [
        {"ad_group": r.ad_group.name, "strength": r.ad_group_ad.ad_strength.name}
        for r in svc.search(
            customer_id=cid,
            query="""
            SELECT ad_group.name, ad_group_ad.ad_strength
            FROM ad_group_ad
            WHERE campaign.status = 'ENABLED' AND ad_group.status = 'ENABLED'
              AND ad_group_ad.status = 'ENABLED'
            """,
        )
    ]
    return kws, ads


def main():
    parser = argparse.ArgumentParser(description="Emit Google Ads health-change webhook")
    parser.add_argument("--client-key", default="sns-roofing")
    parser.add_argument("--cid", default="7652614543")
    parser.add_argument("--state-file", default="/tmp/ads_health_prev_sns.json")
    parser.add_argument(
        "--webhook-url",
        default=os.environ.get("COMMANDDESK_WEBHOOK_URL", "http://127.0.0.1:4141/api/webhooks/ads-health-change"),
    )
    parser.add_argument("--emit", action="store_true")
    args = parser.parse_args()

    curr_kws, curr_ads = _fetch_vitals(args.cid)
    state_path = Path(args.state_file)
    prev = json.loads(state_path.read_text()) if state_path.exists() else {}
    payload = {
        "client_key": args.client_key,
        "cid": args.cid,
        "previous_keywords": prev.get("keywords", []),
        "previous_ads": prev.get("ads", []),
        "current_keywords": curr_kws,
        "current_ads": curr_ads,
    }
    print(f"Prepared payload: kws={len(curr_kws)} ads={len(curr_ads)} emit={args.emit}")
    if not args.emit:
        return

    req = urllib.request.Request(
        args.webhook_url,
        data=json.dumps(payload).encode("utf-8"),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=15) as resp:
        print("Webhook response:", resp.status, resp.read().decode("utf-8"))
    state_path.write_text(json.dumps({"keywords": curr_kws, "ads": curr_ads}))


if __name__ == "__main__":
    main()
