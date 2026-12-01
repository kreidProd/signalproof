"""Deterministic Grade A / B / Clean scorer and observed-behavior summary builder."""

from __future__ import annotations

from typing import Any

from sidecar.guardrails import validate_observed_copy


def _count_unprotected_third_party_scripts(pci_evidence: dict[str, Any]) -> int:
    scripts = pci_evidence.get("scripts", [])
    return sum(
        1
        for s in scripts
        if s.get("third_party") and not s.get("sri_present")
    )


def _count_any_unhashed_or_no_sri(pci_evidence: dict[str, Any]) -> int:
    scripts = pci_evidence.get("scripts", [])
    return sum(1 for s in scripts if not s.get("sri_present"))


def score_scan(
    *,
    post_opt_out_trackers: list[dict[str, Any]],
    pre_consent_trackers: list[dict[str, Any]],
    cmp_vendor: str | None,
    pci_merchant_managed: bool,
    pci_evidence: dict[str, Any],
    health_rules_triggered: int,
) -> str:
    """Compute deterministic Grade A, B, or Clean from observed technical evidence."""
    post_ad_or_replay = [
        t
        for t in post_opt_out_trackers
        if t.get("category") in {"ad_pixel", "session_replay"}
    ]
    if post_ad_or_replay or health_rules_triggered > 0:
        return "A"

    unprotected_tp = _count_unprotected_third_party_scripts(pci_evidence)
    if (
        pci_merchant_managed
        and unprotected_tp > 0
        and not pci_evidence.get("csp_has_script_src", False)
    ):
        return "A"

    if (
        post_opt_out_trackers
        or (pre_consent_trackers and cmp_vendor is None)
        or (
            pci_merchant_managed
            and (
                not pci_evidence.get("csp_present", False)
                or _count_any_unhashed_or_no_sri(pci_evidence) > 0
            )
        )
    ):
        return "B"

    return "Clean"


def build_observed_summary(
    *,
    domain: str,
    platform: str,
    cmp_vendor: str | None,
    grade: str,
    post_opt_out_trackers: list[dict[str, Any]],
    pci_merchant_managed: bool,
    pci_evidence: dict[str, Any],
    health_rules_triggered: int,
) -> str:
    """Build factual observed-behavior summary and validate against FORBIDDEN_TERMS."""
    cmp_label = cmp_vendor or "No CMP detected"
    pci_label = "merchant-managed checkout scripts" if pci_merchant_managed else "locked checkout"
    unprotected = _count_unprotected_third_party_scripts(pci_evidence)
    summary = (
        f"Observed scan for {domain} ({platform}, {cmp_label}, {pci_label}): "
        f"Grade {grade}; {len(post_opt_out_trackers)} tracker request(s) after opt-out/Sec-GPC; "
        f"{unprotected} third-party script(s) without SRI; "
        f"{health_rules_triggered} health-context rule finding(s)."
    )
    return validate_observed_copy(summary)
