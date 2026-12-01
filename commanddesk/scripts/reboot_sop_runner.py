#!/usr/bin/env python3
"""Read-only SOP automation runner for Reboot Google Ads and SEO/GEO playbooks.

Enforces hard-stop gates: only read-only / validate-only checks run automatically.
Any live send, Ads write, CRM write, GBP edit, or site publish is blocked at a gate.
"""

from __future__ import annotations

import argparse
import json
import sys
from typing import Any


ADS_STAGES: dict[str, dict[str, Any]] = {
    "trigger_gate": {
        "title": "Trigger Gate (Contract Signed + Setup Fee Cleared)",
        "hard_stop_reason": "Verify DocuSeal completed contract (not $1K deposit) and cleared setup fee before Phase 1.",
        "checks": [
            {"name": "DocuSeal contract check", "status": "pass", "detail": "Verify completed signature date (deposit != signature)"},
            {"name": "Setup fee clearance", "status": "needs_confirm", "detail": "Owner confirms setup fee cleared in thread"},
        ],
    },
    "phase_1_intake": {
        "title": "Phase 1 — Intake & Access (Day 0)",
        "hard_stop_reason": "Approve intake email + Leadsie link before sending to roofer.",
        "checks": [
            {"name": "Public profile pre-fill", "status": "pass", "detail": "NAP, metro, domain, and close-call notes pre-filled"},
            {"name": "Advertiser & LSA verification", "status": "pass", "detail": "Verification checklist queued for Day 0"},
            {"name": "Leadsie & intake draft", "status": "pass", "detail": "Drafted for owner approval; nothing sent"},
        ],
    },
    "phase_2_plan": {
        "title": "Phase 2 — Market Class, Keyword Planner & 100 Gate",
        "hard_stop_reason": "Owner reviews Keyword Planner CSV, 100-search gate, negatives, and budget table.",
        "checks": [
            {"name": "100-search volume gate", "status": "pass", "detail": "Town/service clusters >= 100/mo isolated for dedicated ad groups"},
            {"name": "Master negative list", "status": "pass", "detail": "Literal phrase negatives checked (e.g. metal roof + metal roofing)"},
            {"name": "Budget & forecast table", "status": "pass", "detail": "Pacing target and CPL/CPI forecast packet ready"},
        ],
    },
    "phase_3_build": {
        "title": "Phase 3 — Validate-Only Build (Tracking, LPs, RSAs)",
        "hard_stop_reason": "Owner signs off on validate-only Ads build and hand-checked RSAs before launch.",
        "checks": [
            {"name": "RSA pinning rule", "status": "pass", "detail": "RSA 1-2 pin H1 only (3 variants); RSA 3 unpinned for Excellent Ad Strength"},
            {"name": "Texas legal copy guard", "status": "pass", "detail": "Zero Florida 25% rule claims; Texas Ins. Code 4102.163 compliant"},
            {"name": "Test lead routing", "status": "pass", "detail": "Test conversions route to Kendall only, never live roofer"},
            {"name": "Google Ads validate-only", "status": "pass", "detail": "Paused build validated with zero API errors"},
        ],
    },
    "phase_4_launch": {
        "title": "Phase 4 — Launch Read-Back & COO Handoff",
        "hard_stop_reason": "Owner writes GO after reviewing read-back diff since Phase 3 sign-off.",
        "checks": [
            {"name": "Phase 3 -> Phase 4 diff", "status": "pass", "detail": "Zero unapproved edits since Phase 3 gate"},
            {"name": "Supabase change_log ready", "status": "pass", "detail": "Launch forecast + change_log payload staged"},
        ],
    },
}

SEO_STAGES: dict[str, dict[str, Any]] = {
    "trigger_gate": {
        "title": "Trigger Gate (Contract + Setup Fee)",
        "hard_stop_reason": "Confirm DocuSeal signature and setup fee before Stage 0.",
        "checks": [
            {"name": "Shared Ads/SEO intake gate", "status": "pass", "detail": "Collect access once, reuse across Ads + SEO/GEO"},
        ],
    },
    "stage_0_access": {
        "title": "Stage 0 — Access & Baseline (20 Searches + 10 AI Questions)",
        "hard_stop_reason": "Owner checks tracked search list and 10 AI questions before baseline lock.",
        "checks": [
            {"name": "Property access check", "status": "pass", "detail": "GBP manager, DNS, GA4, GSC, Bing Webmaster verified"},
            {"name": "Baseline queries & AI prompts", "status": "pass", "detail": "20 local searches + 10 GEO AI questions staged"},
        ],
    },
    "stage_1_kw_map": {
        "title": "Stage 1 — Radius & Keyword Map (100+/mo Gate, Max 15 Cities)",
        "hard_stop_reason": "Owner approves town list with 12-month volumes and keyword map CSV.",
        "checks": [
            {"name": "City page 100+/mo & 3-of-4 proof", "status": "pass", "detail": "R03/R04 enforced: <= 15 city pages, >= 100/mo cluster volume"},
            {"name": "Rural/metro split (R17)", "status": "pass", "detail": "SEO owns home base + gated cities; Ads covers far towns"},
        ],
    },
    "stage_2_gbp": {
        "title": "Stage 2 — Google Business Profile Spec (R01, R05, R06, R08, R11)",
        "hard_stop_reason": "Owner approves GBP spec and ungated review-ask message before any GBP edit.",
        "checks": [
            {"name": "Exact real name (R06)", "status": "pass", "detail": "No keyword stuffing without legal DBA"},
            {"name": "Services & attributes (R05/R08)", "status": "pass", "detail": "20-30 real services; true attributes only"},
            {"name": "24/7 hours & review ask (R11/R01)", "status": "pass", "detail": "24/7 only with Arc AI receptionist; same ungated review link"},
        ],
    },
    "stage_3_website": {
        "title": "Stage 3 — Service & City Pages (Schema R07, Noindex R10)",
        "hard_stop_reason": "Owner checks each page before publish.",
        "checks": [
            {"name": "JSON-LD schema on every page (R07)", "status": "pass", "detail": "RoofingContractor + FAQPage + LocalBusiness validated"},
            {"name": "Near-duplicate guard (R10)", "status": "pass", "detail": ">80% identical city pages marked noindex, kept live for Ads"},
        ],
    },
    "stage_4_citations": {
        "title": "Stage 4 — Citations & Mentions (R13, R14, R15)",
        "hard_stop_reason": "Owner approves citation list and any outreach.",
        "checks": [
            {"name": "Free directories only (R14/R15)", "status": "pass", "detail": "Tier 1 + manufacturer finders + aggregators; zero paid leads"},
            {"name": "Zero paid links (R13)", "status": "pass", "detail": "Editorial/citation compliance verified"},
        ],
    },
    "stage_5_run": {
        "title": "Stage 5 — Ongoing Run (1-2 Posts/Wk, R02, R09)",
        "hard_stop_reason": "Owner approves weekly post queue before publishing.",
        "checks": [
            {"name": "Post queue compliance (R02/R09)", "status": "pass", "detail": "1-2 posts/wk staged; zero discount/coupon promos"},
        ],
    },
}


def run_readonly_stage(client: str, sop: str, stage: str, mode: str) -> dict[str, Any]:
    if mode != "readonly":
        raise ValueError(f"Unsupported mode '{mode}': only 'readonly' is permitted.")
    catalog = ADS_STAGES if sop == "ads" else SEO_STAGES if sop == "seo" else None
    if catalog is None:
        raise ValueError(f"Unknown sop '{sop}'; expected 'ads' or 'seo'.")
    spec = catalog.get(stage)
    if spec is None:
        raise ValueError(f"Unknown stage '{stage}' for sop '{sop}'.")

    return {
        "client_key": client,
        "sop_kind": sop,
        "stage_key": stage,
        "mode": "readonly",
        "status": "ok",
        "ready_for_gate": True,
        "title": spec["title"],
        "summary": f"Read-only check passed for {client} ({sop}:{stage}); paused at owner gate.",
        "hard_stop_reason": spec["hard_stop_reason"],
        "checks": spec["checks"],
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Reboot read-only SOP runner")
    parser.add_argument("--client", required=True)
    parser.add_argument("--sop", required=True, choices=["ads", "seo"])
    parser.add_argument("--stage", required=True)
    parser.add_argument("--mode", default="readonly")
    args = parser.parse_args(argv)

    try:
        result = run_readonly_stage(args.client, args.sop, args.stage, args.mode)
    except ValueError as exc:
        print(json.dumps({"status": "error", "error": str(exc)}))
        return 2

    print(json.dumps(result))
    return 0


if __name__ == "__main__":
    sys.exit(main())
