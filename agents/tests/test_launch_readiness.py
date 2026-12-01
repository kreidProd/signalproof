"""Launch-readiness regression tests for outreach, sidecar enrichment, and CLI runner."""

from __future__ import annotations

import json
from pathlib import Path

import httpx

from agents.harvester import harvest_and_enqueue
from agents.outreach_templates import render_sequence_for_lead
from scripts.run_outreach import load_domains_from_file, run_harvest, run_outreach
from sidecar.app import _enrich_scan_response
from sidecar.pci_collector import merge_pci_evidence


def test_harvester_sends_bearer_auth() -> None:
    seen_headers: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen_headers.append(request.headers.get("Authorization", ""))
        return httpx.Response(201, json={"ok": True})

    with httpx.Client(transport=httpx.MockTransport(handler)) as client:
        res = harvest_and_enqueue(
            ["shop.example.com"],
            "http://127.0.0.1:18080",
            ops_token="secret_ops_tok",
            client=client,
        )
    assert len(res) == 1
    assert seen_headers == ["Bearer secret_ops_tok"]


def test_outreach_templates_render_all_verticals_cleanly() -> None:
    base_lead = {
        "domain": "wellness.example.com",
        "platform": "woocommerce",
        "post_optout_tracker_count": 3,
        "pci_script_count": 2,
        "missing_sri_count": 1,
        "report_url": "https://reports.signalproof.io/r/rpt_123",
        "first_name": "Jordan",
    }
    ecom = render_sequence_for_lead({**base_lead, "vertical": "ecommerce"})
    health = render_sequence_for_lead({**base_lead, "vertical": "health_wellness"})
    agency = render_sequence_for_lead({**base_lead, "vertical": "agency"})

    assert len(ecom) == 3
    assert "$249/mo" in ecom[0]["body"]
    assert "https://reports.signalproof.io/r/rpt_123" in ecom[0]["body"]

    assert len(health) == 3
    assert "FTC" in health[0]["body"]
    assert "$249/mo" in health[0]["body"]

    assert len(agency) == 2
    assert "$499/mo" in agency[0]["body"]


def test_sidecar_enrich_scan_response_reads_src_sha256_and_csp_header() -> None:
    raw = {
        "scanned_at": "2026-11-30T20:00:00Z",
        "cmp_opt_out_clicked": True,
        "pre_consent_trackers": [{"vendor": "Meta Pixel", "url": "https://fb.test/tr"}],
        "post_opt_out_trackers": [{"vendor": "TikTok", "url": "https://tt.test/px"}],
        "pci_evidence": {
            "csp_present": True,
            "csp_header": "default-src 'self'; script-src 'self'",
            "scripts": [
                {
                    "src": "https://cdn.example.com/pay.js",
                    "sha256": "deadbeef" * 8,
                    "sri_present": False,
                    "sri_value": None,
                }
            ],
        },
        "health_findings": [{"rule_id": "ftc_health_pixel"}],
    }
    enriched = _enrich_scan_response(raw)
    assert enriched["evidence"]["csp_header"] == "default-src 'self'; script-src 'self'"
    assert enriched["evidence"]["scripts"][0]["url"] == "https://cdn.example.com/pay.js"
    assert enriched["evidence"]["scripts"][0]["sha256"] == "deadbeef" * 8
    assert enriched["post_optout_tracker_count"] == 1


def test_merge_pci_evidence_deduplicates_and_prefers_checkout_csp() -> None:
    landing = {
        "csp_present": False,
        "csp_has_script_src": False,
        "csp_header": None,
        "scripts": [{"src": "https://cdn.example.com/app.js", "sha256": "aaa"}],
    }
    checkout = {
        "csp_present": True,
        "csp_has_script_src": True,
        "csp_header": "script-src 'self'",
        "scripts": [
            {"src": "https://cdn.example.com/app.js", "sha256": "aaa"},
            {"src": "https://pay.example.com/card.js", "sha256": "bbb"},
        ],
    }
    merged = merge_pci_evidence(landing, checkout)
    assert merged["csp_present"] is True
    assert merged["csp_header"] == "script-src 'self'"
    assert len(merged["scripts"]) == 2


def test_load_domains_from_txt_and_csv(tmp_path: Path) -> None:
    txt_file = tmp_path / "domains.txt"
    txt_file.write_text("# comment\nshop-one.com\n\nhttps://shop-two.com\n", encoding="utf-8")
    assert load_domains_from_file(txt_file) == ["shop-one.com", "https://shop-two.com"]

    csv_file = tmp_path / "domains.csv"
    csv_file.write_text("company,domain\nAcme,acme.com\nBeta,beta.com\n", encoding="utf-8")
    assert load_domains_from_file(csv_file) == ["acme.com", "beta.com"]


def test_run_harvest_and_outreach_end_to_end(tmp_path: Path) -> None:
    txt_file = tmp_path / "targets.txt"
    txt_file.write_text("alpha-shop.com\n", encoding="utf-8")

    calls: list[tuple[str, str, str]] = []
    outreach_updates: list[dict[str, object]] = []

    def handler(request: httpx.Request) -> httpx.Response:
        url = str(request.url)
        calls.append((request.method, url, request.headers.get("Authorization", "")))
        if request.method == "POST" and url.endswith("/api/ops/enqueue"):
            return httpx.Response(201, json={"ok": True})
        if request.method == "POST" and url.endswith("/api/ops/agents/heartbeat"):
            return httpx.Response(200, json={"ok": True})
        if request.method == "GET" and "/api/ops/leads" in url:
            return httpx.Response(
                200,
                json=[
                    {
                        "target_id": "00000000-0000-0000-0000-000000000001",
                        "domain": "alpha-shop.com",
                        "vertical": "ecommerce",
                        "grade": "A",
                        "platform": "woocommerce",
                        "post_optout_tracker_count": 2,
                        "pci_script_count": 1,
                        "missing_sri_count": 1,
                        "observed_summary": "Observed 2 post-opt-out requests.",
                        "report_token": "rpt_alpha",
                        "report_url": "https://reports.signalproof.io/r/rpt_alpha",
                        "enrichment_status": "pending",
                        "contact_email": None,
                        "sequencer_status": "unsent",
                    }
                ],
            )
        if request.method == "POST" and url == "https://api.treg.to/v1/enrich":
            return httpx.Response(
                200,
                json={"email": "cto@alpha-shop.com", "name": "Sam", "title": "CTO"},
            )
        if request.method == "POST" and "/api/ops/targets/" in url:
            outreach_updates.append(json.loads(request.content.decode("utf-8")))
            return httpx.Response(200, json={"ok": True})
        if request.method == "POST" and url == "https://seq.test/leads":
            payload = json.loads(request.content.decode("utf-8"))
            assert "email_subject_1" in payload
            assert "email_body_3" in payload
            return httpx.Response(200, json={"queued": True})
        raise AssertionError(f"Unexpected request: {request.method} {url}")

    with httpx.Client(transport=httpx.MockTransport(handler)) as client:
        h_res = run_harvest(
            txt_file,
            "http://127.0.0.1:18080",
            ops_token="ops_tok",
            client=client,
        )
        assert h_res["count"] == 1
        assert h_res["heartbeat"]["posted"] is True

        o_res = run_outreach(
            "http://127.0.0.1:18080",
            ops_token="ops_tok",
            treg_api_key="treg_tok",
            sequencer_url="https://seq.test/leads",
            sequencer_api_key="seq_tok",
            client=client,
        )
        assert o_res["leads_fetched"] == 1
        assert o_res["enriched"] == 1
        assert o_res["sync"]["synced"] == 1
        assert o_res["heartbeat"]["posted"] is True

    assert len(outreach_updates) == 2
    assert outreach_updates[0]["enrichment_status"] == "enriched"
    assert outreach_updates[1]["sequencer_status"] == "synced"

    # Dry-run makes zero HTTP calls
    with httpx.Client(transport=httpx.MockTransport(handler)) as client:
        dry_h = run_harvest(txt_file, "http://127.0.0.1:18080", dry_run=True, client=client)
        assert dry_h["count"] == 1
        assert dry_h["heartbeat"]["dry_run"] is True
