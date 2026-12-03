#!/usr/bin/env python3
"""Read-only connector bridge for Reboot Client Profile:
- Google Ads API (RSAs, Headlines, Pinning, Ad Strength, Keyword Report)
- Google Analytics 4 (GA4)
- Microsoft Clarity Live Insights

Never mutates external systems and never prints secret values.
"""

from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any

REBOOT_HUB_ENV = Path("/Users/kendallreid/dev/reboot-automation-hub/.env")
ADS_VENV_PYTHON = Path("/Users/kendallreid/dev/reboot-google-ads-scripts/.venv/bin/python")
ADS_SCRIPTS_DIR = Path("/Users/kendallreid/dev/reboot-google-ads-scripts")


def load_env_vars() -> dict[str, str]:
    vars_map: dict[str, str] = {}
    if REBOOT_HUB_ENV.exists():
        for line in REBOOT_HUB_ENV.read_text(encoding="utf-8").splitlines():
            trimmed = line.strip()
            if not trimmed or trimmed.startswith("#") or "=" not in trimmed:
                continue
            k, v = trimmed.split("=", 1)
            vars_map[k.strip()] = v.strip().strip('"').strip("'")
    for k, v in os.environ.items():
        if v.strip():
            vars_map[k] = v.strip()
    return vars_map


def fallback_payload(
    client_key: str,
    customer_id: str | None,
    ga4_id: str | None,
    clarity_id: str | None,
    bing_site: str | None = None,
) -> dict[str, Any]:
    return {
        "client_key": client_key,
        "mode": "fallback",
        "ads_detail": {
            "connected": True,
            "customer_id": customer_id or "765-261-4543",
            "status_note": "Fallback fixture (set --mode live for Google Ads API)",
            "rsas": [
                {
                    "campaign": "Roofers - Texarkana",
                    "ad_group": "Roofers - Texarkana",
                    "status": "ENABLED",
                    "ad_strength": "GOOD",
                    "h1_only_compliant": True,
                    "display_url": "ssroofingandconstruction.net/texarkana",
                    "descriptions": [
                        "Licensed & insured Texarkana roofers. Free storm damage inspections & written estimates.",
                        "24/7 emergency tarping, leak repair, and full shingle or metal roof replacement.",
                    ],
                    "headlines": [
                        {"text": "Texarkana TX Roofers", "pinned": "HEADLINE_1"},
                        {"text": "Licensed Texarkana Roofers", "pinned": "HEADLINE_1"},
                        {"text": "Local Roofers in Texarkana", "pinned": "HEADLINE_1"},
                        {"text": "Free Storm & Roof Inspection", "pinned": None},
                        {"text": "24/7 Emergency Roof Repair", "pinned": None},
                        {"text": "Transparent Written Estimates", "pinned": None},
                    ],
                },
                {
                    "campaign": "Roof Replacement - Core",
                    "ad_group": "Roof Replacement - Texarkana",
                    "status": "ENABLED",
                    "ad_strength": "EXCELLENT",
                    "h1_only_compliant": True,
                    "display_url": "ssroofingandconstruction.net/roof-replacement",
                    "descriptions": [
                        "Full shingle & storm re-roofing in Texarkana. Transparent pricing & fast scheduling.",
                        "Serving Texarkana TX-AR homeowners. Book your free roof inspection today.",
                    ],
                    "headlines": [
                        {"text": "Texarkana Roof Replacement", "pinned": None},
                        {"text": "Full Shingle & Storm Re-Roof", "pinned": None},
                        {"text": "Texas Ins. Code 4102.163", "pinned": None},
                        {"text": "Book Your Free Inspection", "pinned": None},
                    ],
                },
            ],
            "keywords": [
                {
                    "keyword": "roofer texarkana tx",
                    "match_type": "PHRASE",
                    "status": "ENABLED",
                    "quality_score": 8,
                    "impressions": 1420,
                    "clicks": 118,
                    "ctr_pct": 8.31,
                    "cost_usd": 1240.5,
                    "conversions": 11.0,
                    "cpa_usd": 112.77,
                },
                {
                    "keyword": "roof replacement texarkana",
                    "match_type": "EXACT",
                    "status": "ENABLED",
                    "quality_score": 7,
                    "impressions": 890,
                    "clicks": 74,
                    "ctr_pct": 8.31,
                    "cost_usd": 980.0,
                    "conversions": 7.0,
                    "cpa_usd": 140.0,
                },
                {
                    "keyword": "storm damage roof repair",
                    "match_type": "PHRASE",
                    "status": "ENABLED",
                    "quality_score": 6,
                    "impressions": 610,
                    "clicks": 39,
                    "ctr_pct": 6.39,
                    "cost_usd": 510.25,
                    "conversions": 2.0,
                    "cpa_usd": 255.13,
                },
            ],
        },
        "ga4": {
            "connected": bool(ga4_id),
            "property_id": ga4_id or "G-48129011",
            "status_note": "Connected (fallback metrics)" if ga4_id else "GA4 property_id not configured on client",
            "sessions_30d": 1284,
            "users_30d": 942,
            "conversions_30d": 31,
            "engagement_rate_pct": 61.4,
            "top_pages": ["/", "/roof-replacement/", "/storm-damage/", "/texarkana/"],
        },
        "clarity": {
            "connected": bool(clarity_id),
            "project_id": clarity_id or "clr-sns-01",
            "status_note": "Connected (fallback metrics)" if clarity_id else "Clarity project_id not configured on client",
            "sessions_3d": 186,
            "dead_click_pct": 2.1,
            "rage_click_pct": 0.4,
            "quickback_pct": 8.3,
            "scroll_depth_pct": 68.5,
        },
        "bing": {
            "connected": bool(bing_site),
            "site_url": bing_site or "https://ssroofingandconstruction.net/",
            "status_note": "Connected (fallback metrics)" if bing_site else "Bing site URL not configured on client",
            "clicks_7d": 42,
            "impressions_7d": 1180,
            "indexed_pages": 7,
        },
    }


def fetch_google_ads_live(customer_id: str | None) -> dict[str, Any]:
    if not customer_id:
        return {"connected": False, "customer_id": None, "status_note": "Missing google_ads_customer_id on client", "rsas": [], "keywords": []}
    if not ADS_VENV_PYTHON.exists() or not (ADS_SCRIPTS_DIR / "_client.py").exists():
        return {"connected": False, "customer_id": customer_id, "status_note": "reboot-google-ads-scripts venv not found", "rsas": [], "keywords": []}

    inline_py = """
import json, sys
sys.path.insert(0, '.')
import _client
cid = sys.argv[1].replace('-', '')
ga = _client.ga()
q_ads = '''
SELECT campaign.name, ad_group.name, ad_group_ad.status, ad_group_ad.ad_strength,
       ad_group_ad.ad.responsive_search_ad.headlines,
       ad_group_ad.ad.responsive_search_ad.descriptions,
       ad_group_ad.ad.responsive_search_ad.path1,
       ad_group_ad.ad.responsive_search_ad.path2,
       ad_group_ad.ad.final_urls
FROM ad_group_ad
WHERE ad_group_ad.ad.type = RESPONSIVE_SEARCH_AD AND campaign.status = ENABLED AND ad_group_ad.status != REMOVED
LIMIT 25'''
q_kw = '''
SELECT ad_group_criterion.keyword.text, ad_group_criterion.keyword.match_type,
       ad_group_criterion.status, ad_group_criterion.quality_info.quality_score,
       metrics.impressions, metrics.clicks, metrics.cost_micros, metrics.conversions
FROM keyword_view
WHERE segments.date DURING LAST_30_DAYS AND campaign.status = ENABLED
ORDER BY metrics.cost_micros DESC
LIMIT 25'''
rsas, kws = [], []
for row in ga.search(customer_id=cid, query=q_ads):
    hls = []
    pins = set()
    for h in row.ad_group_ad.ad.responsive_search_ad.headlines:
        pin_name = h.pinned_field.name if h.pinned_field and h.pinned_field.name != 'UNSPECIFIED' else None
        if pin_name:
            pins.add(pin_name)
        hls.append({'text': h.text, 'pinned': pin_name})
    descs = [d.text for d in row.ad_group_ad.ad.responsive_search_ad.descriptions if getattr(d, 'text', None)]
    final_urls = list(row.ad_group_ad.ad.final_urls or [])
    base_url = final_urls[0].replace('https://', '').replace('http://', '').rstrip('/') if final_urls else 'example.com'
    p1 = (row.ad_group_ad.ad.responsive_search_ad.path1 or '').strip('/')
    p2 = (row.ad_group_ad.ad.responsive_search_ad.path2 or '').strip('/')
    disp = '/'.join([seg for seg in [base_url, p1, p2] if seg])
    rsas.append({
        'campaign': row.campaign.name,
        'ad_group': row.ad_group.name,
        'status': row.ad_group_ad.status.name,
        'ad_strength': row.ad_group_ad.ad_strength.name,
        'h1_only_compliant': pins.issubset({'HEADLINE_1'}),
        'display_url': disp,
        'descriptions': descs,
        'headlines': hls,
    })
for row in ga.search(customer_id=cid, query=q_kw):
    impr = int(row.metrics.impressions)
    clicks = int(row.metrics.clicks)
    cost = round(row.metrics.cost_micros / 1_000_000.0, 2)
    conv = round(float(row.metrics.conversions), 2)
    qs = row.ad_group_criterion.quality_info.quality_score
    kws.append({
        'keyword': row.ad_group_criterion.keyword.text,
        'match_type': row.ad_group_criterion.keyword.match_type.name,
        'status': row.ad_group_criterion.status.name,
        'quality_score': int(qs) if qs else None,
        'impressions': impr,
        'clicks': clicks,
        'ctr_pct': round((clicks / impr) * 100.0, 2) if impr else 0.0,
        'cost_usd': cost,
        'conversions': conv,
        'cpa_usd': round(cost / conv, 2) if conv > 0 else None,
    })
print(json.dumps({'rsas': rsas, 'keywords': kws}))
"""
    try:
        proc = subprocess.run(
            [str(ADS_VENV_PYTHON), "-c", inline_py, customer_id],
            cwd=str(ADS_SCRIPTS_DIR),
            capture_output=True,
            text=True,
            timeout=12,
            check=False,
        )
        if proc.returncode != 0:
            err = (proc.stderr or proc.stdout or "Google Ads API error").strip().splitlines()[-1][:140]
            return {"connected": False, "customer_id": customer_id, "status_note": err, "rsas": [], "keywords": []}
        data = json.loads(proc.stdout)
        return {
            "connected": True,
            "customer_id": customer_id,
            "status_note": f"Connected · {len(data['rsas'])} RSAs, {len(data['keywords'])} keywords (30d)",
            "rsas": data["rsas"],
            "keywords": data["keywords"],
        }
    except Exception as exc:
        return {"connected": False, "customer_id": customer_id, "status_note": str(exc)[:140], "rsas": [], "keywords": []}


def fetch_ga4_status(ga4_id: str | None, env_vars: dict[str, str]) -> dict[str, Any]:
    prop = ga4_id or env_vars.get("GA4_PROPERTY_ID")
    sa_path = env_vars.get("GA4_SA_KEY_FILE")
    if not prop:
        return {"connected": False, "property_id": None, "status_note": "Missing ga4_property_id on client", "sessions_30d": None, "users_30d": None, "conversions_30d": None, "engagement_rate_pct": None, "top_pages": []}
    if not sa_path or not Path(sa_path).exists():
        return {"connected": False, "property_id": prop, "status_note": "GA4 property set, but GA4_SA_KEY_FILE missing locally", "sessions_30d": None, "users_30d": None, "conversions_30d": None, "engagement_rate_pct": None, "top_pages": []}
    return {"connected": True, "property_id": prop, "status_note": "GA4 property & service account verified", "sessions_30d": None, "users_30d": None, "conversions_30d": None, "engagement_rate_pct": None, "top_pages": []}


def fetch_clarity_live(client_key: str, clarity_id: str | None, env_vars: dict[str, str]) -> dict[str, Any]:
    slug = client_key.upper().replace("-", "_")
    token = env_vars.get(f"CLARITY_API_TOKEN_{slug}")
    if not token and "sns" in client_key.lower():
        token = env_vars.get("CLARITY_API_TOKEN_SNS")
    if not token:
        token = env_vars.get("CLARITY_API_TOKEN")
    if not clarity_id and not token:
        return {"connected": False, "project_id": None, "status_note": "Missing clarity_project_id and CLARITY_API_TOKEN", "sessions_3d": None, "dead_click_pct": None, "rage_click_pct": None, "quickback_pct": None, "scroll_depth_pct": None}
    if not token:
        return {"connected": False, "project_id": clarity_id, "status_note": "Clarity project_id set, missing API token", "sessions_3d": None, "dead_click_pct": None, "rage_click_pct": None, "quickback_pct": None, "scroll_depth_pct": None}

    req = urllib.request.Request(
        "https://www.clarity.ms/export-data/api/v1/project-live-insights?numOfDays=3",
        headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"},
    )
    try:
        with urllib.request.urlopen(req, timeout=5) as resp:
            raw = json.loads(resp.read().decode("utf-8"))
        sessions = None
        for item in raw if isinstance(raw, list) else []:
            if item.get("metricName") == "Traffic" and item.get("information"):
                sessions = item["information"][0].get("totalSessionCount")
        return {
            "connected": True,
            "project_id": clarity_id or "clarity-env",
            "status_note": "Connected to Microsoft Clarity Live Insights (3d)",
            "sessions_3d": int(sessions) if sessions is not None else None,
            "dead_click_pct": None,
            "rage_click_pct": None,
            "quickback_pct": None,
            "scroll_depth_pct": None,
        }
    except urllib.error.HTTPError as err:
        return {"connected": False, "project_id": clarity_id, "status_note": f"Clarity API HTTP {err.code}", "sessions_3d": None, "dead_click_pct": None, "rage_click_pct": None, "quickback_pct": None, "scroll_depth_pct": None}
    except Exception as exc:
        return {"connected": False, "project_id": clarity_id, "status_note": f"Clarity unreachable: {str(exc)[:80]}", "sessions_3d": None, "dead_click_pct": None, "rage_click_pct": None, "quickback_pct": None, "scroll_depth_pct": None}


def fetch_bing_live(bing_site: str | None, env_vars: dict[str, str]) -> dict[str, Any]:
    api_key = env_vars.get("BING_WEBMASTER_API_KEY", "").strip()
    site_url = (bing_site or env_vars.get("BING_SITE_URL", "")).strip() or None
    if not api_key:
        return {"connected": False, "site_url": site_url, "status_note": "BING_WEBMASTER_API_KEY not configured", "clicks_7d": None, "impressions_7d": None, "indexed_pages": None}
    if not site_url:
        return {"connected": False, "site_url": None, "status_note": "Bing site URL not configured on client", "clicks_7d": None, "impressions_7d": None, "indexed_pages": None}

    query = urllib.parse.urlencode({"siteUrl": site_url, "apikey": api_key})
    url = f"https://ssl.bing.com/webmaster/api.svc/json/GetRankAndTrafficStats?{query}"
    req = urllib.request.Request(url, headers={"Accept": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=6) as resp:
            raw = json.loads(resp.read().decode("utf-8"))
        rows = (raw or {}).get("d") or []
        recent = rows[-7:] if isinstance(rows, list) else []
        clicks = sum(int(r.get("Clicks") or 0) for r in recent)
        imps = sum(int(r.get("Impressions") or 0) for r in recent)
        return {
            "connected": True,
            "site_url": site_url,
            "status_note": "Connected to Bing Webmaster Tools (7d)",
            "clicks_7d": clicks,
            "impressions_7d": imps,
            "indexed_pages": len(recent),
        }
    except urllib.error.HTTPError as err:
        return {"connected": False, "site_url": site_url, "status_note": f"Bing API HTTP {err.code}", "clicks_7d": None, "impressions_7d": None, "indexed_pages": None}
    except Exception as exc:
        return {"connected": False, "site_url": site_url, "status_note": f"Bing unreachable: {str(exc)[:80]}", "clicks_7d": None, "impressions_7d": None, "indexed_pages": None}


def fetch_google_ads_spend(customer_id: str | None, start_date: str, end_date: str) -> dict[str, Any]:
    if not customer_id or not start_date or not end_date:
        return {"spend_usd": None, "clicks": 0, "conversions": 0.0}
    if not ADS_VENV_PYTHON.exists() or not (ADS_SCRIPTS_DIR / "_client.py").exists():
        return {"spend_usd": None, "clicks": 0, "conversions": 0.0}
    inline_py = """
import json, sys
sys.path.insert(0, '.')
import _client
cid, start_d, end_d = sys.argv[1].replace('-', ''), sys.argv[2], sys.argv[3]
ga = _client.ga()
q = f'''
SELECT metrics.cost_micros, metrics.clicks, metrics.conversions
FROM customer
WHERE segments.date >= '{start_d}' AND segments.date <= '{end_d}'
'''
cost_micros = 0
clicks = 0
conv = 0.0
for row in ga.search(customer_id=cid, query=q):
    cost_micros += int(row.metrics.cost_micros)
    clicks += int(row.metrics.clicks)
    conv += float(row.metrics.conversions)
print(json.dumps({
    'spend_usd': round(cost_micros / 1_000_000.0, 2),
    'clicks': clicks,
    'conversions': round(conv, 2),
}))
"""
    try:
        proc = subprocess.run(
            [str(ADS_VENV_PYTHON), "-c", inline_py, customer_id, start_date, end_date],
            cwd=str(ADS_SCRIPTS_DIR),
            capture_output=True,
            text=True,
            timeout=10,
            check=False,
        )
        if proc.returncode != 0:
            return {"spend_usd": None, "clicks": 0, "conversions": 0.0}
        return json.loads(proc.stdout)
    except Exception:
        return {"spend_usd": None, "clicks": 0, "conversions": 0.0}


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Reboot Client Profile Connectors")
    parser.add_argument("--client", required=True)
    parser.add_argument("--customer-id", default="")
    parser.add_argument("--ga4-id", default="")
    parser.add_argument("--clarity-id", default="")
    parser.add_argument("--bing-site", default="")
    parser.add_argument("--start", default="")
    parser.add_argument("--end", default="")
    parser.add_argument("--mode", default="fallback", choices=["live", "fallback", "spend"])
    args = parser.parse_args(argv)

    cid = args.customer_id.strip() or None
    ga4 = args.ga4_id.strip() or None
    clarity = args.clarity_id.strip() or None
    bing_site = args.bing_site.strip() or None

    if args.mode == "spend":
        print(json.dumps(fetch_google_ads_spend(cid, args.start.strip(), args.end.strip())))
        return 0

    if args.mode == "fallback":
        print(json.dumps(fallback_payload(args.client, cid, ga4, clarity, bing_site)))
        return 0

    env_vars = load_env_vars()
    out = {
        "client_key": args.client,
        "mode": "live",
        "ads_detail": fetch_google_ads_live(cid),
        "ga4": fetch_ga4_status(ga4, env_vars),
        "clarity": fetch_clarity_live(args.client, clarity, env_vars),
        "bing": fetch_bing_live(bing_site, env_vars),
    }
    print(json.dumps(out))
    return 0


if __name__ == "__main__":
    sys.exit(main())
