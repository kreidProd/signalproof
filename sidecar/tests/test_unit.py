"""Unit tests for guardrails, fingerprinter, trackers, health_rules, and scorer."""

from __future__ import annotations

import pytest

from sidecar.fingerprinter import CMP_SIGNATURES, detect_cmp, detect_platform, get_reject_selectors
from sidecar.guardrails import pci_scope_for_platform, validate_observed_copy
from sidecar.health_rules import evaluate_health_rules, load_health_rules
from sidecar.scorer import build_observed_summary, score_scan
from sidecar.trackers import TRACKER_SIGNATURES, classify_requests, classify_tracker


def test_guardrails_forbidden_terms_and_pci_scope() -> None:
    assert pci_scope_for_platform("shopify") is False
    for platform in ("woocommerce", "magento", "bigcommerce", "custom"):
        assert pci_scope_for_platform(platform) is True

    assert validate_observed_copy("Observed ad pixel firing after opt-out.")
    bad_terms = (
        "illegal",
        "violation",
        "violations",
        "unlawful",
        "non-compliant",
        "HIPAA violation",
    )
    for bad in bad_terms:
        with pytest.raises(ValueError):
            validate_observed_copy(f"Site has {bad} behavior.")


def test_tracker_catalog_has_65_plus_distinct_signatures() -> None:
    sigs = {s.signature for s in TRACKER_SIGNATURES}
    assert len(sigs) >= 65
    hit = classify_tracker("https://connect.facebook.net/en_US/fbevents.js")
    assert hit is not None
    assert hit["category"] == "ad_pixel"
    hits = classify_requests(
        [
            "https://static.hotjar.com/c/hotjar-1.js",
            "https://googletagmanager.com/gtm.js?id=GTM-123",
            "https://google-analytics.com/g/collect",
        ]
    )
    assert {h["category"] for h in hits} == {"session_replay", "tag_manager", "analytics"}


def test_fingerprinter_platforms_and_six_cmps() -> None:
    shopify_html = "<script src='https://cdn.shopify.com/s/files/x.js'></script>"
    assert detect_platform(shopify_html) == "shopify"
    assert detect_platform("<div class='woocommerce'></div>") == "woocommerce"
    assert detect_platform("<script>Mage.Cookies.path = '/';</script>") == "magento"
    bc_html = "<script src='https://cdn.bigcommerce.com/x.js'></script>"
    assert detect_platform(bc_html) == "bigcommerce"
    assert detect_platform("<html><body>plain</body></html>") == "custom"

    assert len(CMP_SIGNATURES) == 6
    for sig in CMP_SIGNATURES:
        marker = sig.detect_markers[0]
        assert detect_cmp(f"<div class='{marker}'></div>") == sig.vendor
        assert len(get_reject_selectors(sig.vendor)) >= 1


def test_health_rules_no_hipaa_and_toggle() -> None:
    rules = load_health_rules()
    assert "FTC Act Section 5" in rules["framework_scope"]
    reqs = [{"url": "https://connect.facebook.net/tr?id=1", "referer": "https://ex.com/glp-1-intake"}]
    assert evaluate_health_rules("https://ex.com/glp-1-intake", reqs, enabled=False) == []
    findings = evaluate_health_rules("https://ex.com/glp-1-intake", reqs, enabled=True)
    assert len(findings) == 1
    assert "FTC Act Section 5" in findings[0]["framework"]


def test_scorer_grades() -> None:
    clean = score_scan(
        post_opt_out_trackers=[],
        pre_consent_trackers=[],
        cmp_vendor="OneTrust",
        pci_merchant_managed=False,
        pci_evidence={"csp_present": False, "csp_has_script_src": False, "scripts": []},
        health_rules_triggered=0,
    )
    assert clean == "Clean"

    summary = build_observed_summary(
        domain="example.com",
        platform="shopify",
        cmp_vendor="OneTrust",
        grade=clean,
        post_opt_out_trackers=[],
        pci_merchant_managed=False,
        pci_evidence={"scripts": []},
        health_rules_triggered=0,
    )
    assert "Grade Clean" in summary


def test_scorer_pci_boundaries() -> None:
    # pci_merchant_managed=True, 0 scripts, csp_present=True, csp_has_script_src=False -> Clean
    clean_pci = score_scan(
        post_opt_out_trackers=[],
        pre_consent_trackers=[],
        cmp_vendor="OneTrust",
        pci_merchant_managed=True,
        pci_evidence={"csp_present": True, "csp_has_script_src": False, "scripts": []},
        health_rules_triggered=0,
    )
    assert clean_pci == "Clean"

    # pci_merchant_managed=True, 0 unprotected third-party scripts, csp_present=False -> B
    b_no_csp = score_scan(
        post_opt_out_trackers=[],
        pre_consent_trackers=[],
        cmp_vendor="OneTrust",
        pci_merchant_managed=True,
        pci_evidence={"csp_present": False, "csp_has_script_src": False, "scripts": []},
        health_rules_triggered=0,
    )
    assert b_no_csp == "B"

    # pci_merchant_managed=True, 1 unprotected third-party script, csp_has_script_src=False -> A
    a_unprotected_tp = score_scan(
        post_opt_out_trackers=[],
        pre_consent_trackers=[],
        cmp_vendor="OneTrust",
        pci_merchant_managed=True,
        pci_evidence={
            "csp_present": True,
            "csp_has_script_src": False,
            "scripts": [{"third_party": True, "sri_present": False}],
        },
        health_rules_triggered=0,
    )
    assert a_unprotected_tp == "A"

