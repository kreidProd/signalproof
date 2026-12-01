"""Guardrail-validated outbound email templates for SignalProof Grade-A outreach."""

from __future__ import annotations

from typing import Any

from agents.common import assert_observed_copy


def _greeting(first_name: str) -> str:
    cleaned = first_name.strip()
    return f"Hi {cleaned}," if cleaned else "Hi there,"


def render_ecommerce_sequence(lead: dict[str, Any]) -> list[dict[str, str]]:
    """Render 3-touch Observed Technical Behavior sequence for ecommerce targets."""
    domain = str(lead["domain"])
    platform = str(lead.get("platform", "custom"))
    post_count = int(lead.get("post_optout_tracker_count", 0))
    pci_count = int(lead.get("pci_script_count", 0))
    missing_sri = int(lead.get("missing_sri_count", 0))
    report_url = str(lead.get("report_url", ""))
    greet = _greeting(str(lead.get("first_name", "")))

    touches = [
        {
            "touch": "1",
            "day_offset": "0",
            "subject": f"Technical observation on {domain} ({post_count} post-opt-out requests)",
            "body": (
                f"{greet}\n\n"
                f"We ran an automated browser check on {domain} ({platform}) with Sec-GPC: 1 "
                "enabled and after clicking your banner opt-out control. Our scan observed "
                f"{post_count} third-party tracking request(s) continuing to fire "
                "after opt-out.\n\n"
                f"Here is the unlisted technical preview (noindex, private link): {report_url}\n\n"
                "If your team wants the exact request URLs, checkout script SHA-256 inventory, "
                "remediation checklist, and a 1-click Verify-Fix re-scan, you can unlock the "
                "$497 Technical Exposure & Fix Pack directly on that page (includes 30 days of "
                "automated regression checks, renewing at $249/mo on Day 31 with "
                "1-click cancel).\n\n"
                "Happy to answer any technical questions on the capture."
            ),
        },
        {
            "touch": "2",
            "day_offset": "3",
            "subject": f"Re: {domain} checkout script inventory ({pci_count} scripts observed)",
            "body": (
                f"{greet}\n\n"
                f"Quick follow-up on {domain}: in addition to the post-opt-out requests, our "
                f"checkout capture observed {pci_count} script(s) ({missing_sri} without SRI "
                "integrity attributes).\n\n"
                f"The unlisted preview is still up here: {report_url}\n\n"
                "Unlocking the Fix Pack exports the full SHA-256 script inventory CSV and lets "
                "your developer re-run a 1-click Proof-of-Fix check as soon as tags are gated."
            ),
        },
        {
            "touch": "3",
            "day_offset": "7",
            "subject": f"Closing the loop on {domain}",
            "body": (
                f"{greet}\n\n"
                f"Last note on the technical observation preview for {domain}: {report_url}\n\n"
                "If another person handles tag management or checkout engineering, feel free to "
                "forward them the link. Otherwise I will close out the thread here."
            ),
        },
    ]
    for item in touches:
        assert_observed_copy(item["subject"], context="ecommerce.subject")
        assert_observed_copy(item["body"], context="ecommerce.body")
    return touches


def render_health_wellness_sequence(lead: dict[str, Any]) -> list[dict[str, str]]:
    """Render 3-touch sequence framed strictly around FTC/state health-data technical rules."""
    domain = str(lead["domain"])
    post_count = int(lead.get("post_optout_tracker_count", 0))
    report_url = str(lead.get("report_url", ""))
    greet = _greeting(str(lead.get("first_name", "")))

    touches = [
        {
            "touch": "1",
            "day_offset": "0",
            "subject": f"Observed pixel telemetry on {domain} health-context pages",
            "body": (
                f"{greet}\n\n"
                f"During an automated browser check on {domain} with Sec-GPC: 1 active and "
                f"after opt-out, we observed {post_count} third-party pixel request(s) firing "
                "alongside health-context URLs or parameters.\n\n"
                "Because state health-data privacy rules and FTC technical guidance scrutinize "
                "third-party ad-tech telemetry on intake and wellness flows, we put together an "
                f"unlisted observation preview (noindex): {report_url}\n\n"
                "You can unlock the full technical Fix Pack ($497 one-time, plus 30 days of "
                "weekly regression monitoring, $249/mo on Day 31 with 1-click cancel) directly "
                "from the link if your engineering team wants the exact URLs and 1-click "
                "Verify-Fix re-scan."
            ),
        },
        {
            "touch": "2",
            "day_offset": "3",
            "subject": f"Re: Observed pixel telemetry on {domain}",
            "body": (
                f"{greet}\n\n"
                f"Following up with the private technical preview for {domain}: {report_url}\n\n"
                "The Fix Pack gives your team the exact third-party endpoints observed, "
                "checkout script SHA-256 hashes, and a Proof-of-Fix PDF once tags are updated."
            ),
        },
        {
            "touch": "3",
            "day_offset": "7",
            "subject": f"Closing out {domain} telemetry note",
            "body": (
                f"{greet}\n\n"
                f"Leaving the private link here in case your web team wants it later: "
                f"{report_url}\n\n"
                "No further follow-ups from my side."
            ),
        },
    ]
    for item in touches:
        assert_observed_copy(item["subject"], context="health.subject")
        assert_observed_copy(item["body"], context="health.body")
    return touches


def render_agency_sequence(lead: dict[str, Any]) -> list[dict[str, str]]:
    """Render 2-touch sequence for the $499/mo Agency Shield (15 client sites)."""
    agency_name = str(lead.get("agency_name") or lead.get("domain", "your team"))
    sample_domain = str(lead.get("domain", "client-store.com"))
    report_url = str(lead.get("report_url", ""))
    greet = _greeting(str(lead.get("first_name", "")))

    touches = [
        {
            "touch": "1",
            "day_offset": "0",
            "subject": f"Automated opt-out & checkout script checks for {agency_name} clients",
            "body": (
                f"{greet}\n\n"
                f"We ran a quick technical observation on {sample_domain} and captured "
                "post-opt-out third-party tracking requests and checkout script inventory data "
                f"here (unlisted preview): {report_url}\n\n"
                "For agencies managing multiple storefronts, SignalProof Agency Shield is "
                "$499/mo for up to 15 client domains—covering weekly regression diffs, "
                "checkout script SHA-256/SRI inventories, and 1-click Proof-of-Fix PDFs.\n\n"
                "Worth a quick look if your team wants automated monitoring before client "
                "theme or app updates introduce regressions."
            ),
        },
        {
            "touch": "2",
            "day_offset": "4",
            "subject": f"Re: Automated client site checks for {agency_name}",
            "body": (
                f"{greet}\n\n"
                f"Quick bump on the sample observation for {sample_domain}: {report_url}\n\n"
                "You can start the $499/mo 15-site Agency Shield plan directly from the report "
                "page or reply if you want us to scan 2–3 client domains first."
            ),
        },
    ]
    for item in touches:
        assert_observed_copy(item["subject"], context="agency.subject")
        assert_observed_copy(item["body"], context="agency.body")
    return touches


def render_sequence_for_lead(lead: dict[str, Any]) -> list[dict[str, str]]:
    """Select and render the guardrail-validated sequence based on lead vertical."""
    vertical = str(lead.get("vertical", "ecommerce")).lower()
    if vertical == "agency":
        return render_agency_sequence(lead)
    if vertical == "health_wellness":
        return render_health_wellness_sequence(lead)
    return render_ecommerce_sequence(lead)
