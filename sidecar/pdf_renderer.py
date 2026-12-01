"""Playwright PDF renderer for fix_pack, proof_of_fix, and audit_log templates."""

from __future__ import annotations

import html
from datetime import UTC, datetime
from typing import Any

from sidecar.guardrails import validate_observed_copy
from sidecar.scanner import BrowserPool

VALID_TEMPLATES = frozenset({"fix_pack", "proof_of_fix", "audit_log"})

_BASE_STYLE = """
<style>
  body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
         color: #111827; margin: 36px; line-height: 1.5; font-size: 13px; }
  h1 { font-size: 20px; margin-bottom: 4px; color: #0f172a; }
  h2 { font-size: 15px; margin-top: 20px; border-bottom: 1px solid #e5e7eb; padding-bottom: 4px; }
  .meta { color: #4b5563; font-size: 12px; margin-bottom: 16px; }
  .badge { display: inline-block; padding: 2px 8px; border-radius: 4px;
           background: #e2e8f0; font-weight: 600; font-size: 12px; }
  table { width: 100%; border-collapse: collapse; margin-top: 10px; font-size: 12px; }
  th, td { border: 1px solid #d1d5db; padding: 6px 8px; text-align: left; }
  th { background: #f8fafc; }
</style>
"""


def _esc(val: Any, default: str = "N/A") -> str:
    if val is None or val == "":
        return default
    return html.escape(str(val))


def _render_tracker_rows(trackers: list[dict[str, Any]]) -> str:
    if not trackers:
        return "<tr><td colspan='3'>No tracker requests observed.</td></tr>"
    rows = []
    for t in trackers:
        vendor = t.get("vendor") or t.get("name")
        rows.append(
            "<tr>"
            f"<td>{_esc(vendor)}</td>"
            f"<td>{_esc(t.get('category'))}</td>"
            f"<td>{_esc(t.get('url'))}</td>"
            "</tr>"
        )
    return "".join(rows)


def _render_script_rows(scripts: list[dict[str, Any]]) -> str:
    if not scripts:
        return "<tr><td colspan='4'>No checkout scripts recorded.</td></tr>"
    rows = []
    for s in scripts:
        sri = "Yes" if s.get("sri_present") else "No"
        csp = "Yes" if s.get("csp_covered") else "No"
        rows.append(
            "<tr>"
            f"<td>{_esc(s.get('url') or s.get('src'))}</td>"
            f"<td>{_esc(s.get('sha256'))}</td>"
            f"<td>{sri}</td>"
            f"<td>{csp}</td>"
            "</tr>"
        )
    return "".join(rows)


def _render_fix_pack_html(data: dict[str, Any]) -> str:
    domain = _esc(data.get("domain"))
    grade = _esc(data.get("grade"))
    platform = _esc(data.get("platform"))
    summary = _esc(data.get("observed_summary"), "Observed telemetry summary.")
    rows = _render_tracker_rows(data.get("post_opt_out_trackers", []))
    script_rows = _render_script_rows(data.get("scripts", []))
    return (
        f"<!doctype html><html><head><meta charset='utf-8'>{_BASE_STYLE}</head><body>"
        f"<h1>SignalProof Technical Fix Pack</h1>"
        f"<div class='meta'>Domain: <strong>{domain}</strong> | Platform: {platform} | "
        f"<span class='badge'>Grade {grade}</span></div>"
        f"<h2>Observed Technical Behavior</h2><p>{summary}</p>"
        f"<h2>Requests Observed After Opt-Out / Sec-GPC</h2>"
        f"<table><thead><tr><th>Vendor</th><th>Category</th><th>URL</th></tr></thead>"
        f"<tbody>{rows}</tbody></table>"
        f"<h2>Checkout Script Inventory (SHA-256 / SRI / CSP)</h2>"
        "<table><thead><tr><th>Script URL</th><th>SHA-256</th>"
        "<th>SRI</th><th>CSP</th></tr></thead>"
        f"<tbody>{script_rows}</tbody></table>"
        f"<h2>Recommended Technical Remediation</h2>"
        f"<ul><li>Gate third-party tags on CMP opt-out state and Sec-GPC: 1 header.</li>"
        f"<li>Verify checkout script integrity (SRI) and Content-Security-Policy "
        f"script-src.</li></ul>"
        f"</body></html>"
    )


def _render_proof_of_fix_html(data: dict[str, Any]) -> str:
    domain = _esc(data.get("domain"))
    before_grade = _esc(data.get("before_grade"), "A")
    after_grade = _esc(data.get("after_grade"), "Clean")
    verified_at = _esc(data.get("verified_at"), datetime.now(UTC).isoformat())
    summary = _esc(
        data.get("observed_summary"),
        "Post-remediation verification scan completed.",
    )
    return (
        f"<!doctype html><html><head><meta charset='utf-8'>{_BASE_STYLE}</head><body>"
        f"<h1>SignalProof Proof-of-Fix Verification</h1>"
        f"<div class='meta'>Domain: <strong>{domain}</strong> | Verified: {verified_at}</div>"
        f"<h2>Grade Transition</h2>"
        f"<p>Previous Grade: <span class='badge'>{before_grade}</span> &rarr; "
        f"Current Grade: <span class='badge'>{after_grade}</span></p>"
        f"<h2>Observed Technical Summary</h2><p>{summary}</p>"
        f"</body></html>"
    )


def _render_audit_log_html(data: dict[str, Any]) -> str:
    domain = _esc(data.get("domain"))
    period = _esc(data.get("period"), "Monthly")
    entries = data.get("entries", [])
    rows = []
    for e in entries:
        rows.append(
            "<tr>"
            f"<td>{_esc(e.get('scanned_at'))}</td>"
            f"<td>{_esc(e.get('grade'))}</td>"
            f"<td>{_esc(e.get('observed_summary'))}</td>"
            "</tr>"
        )
    body_rows = "".join(rows) or "<tr><td colspan='3'>No scan entries recorded.</td></tr>"
    return (
        f"<!doctype html><html><head><meta charset='utf-8'>{_BASE_STYLE}</head><body>"
        f"<h1>SignalProof Monitoring Audit Log</h1>"
        f"<div class='meta'>Domain: <strong>{domain}</strong> | Period: {period}</div>"
        f"<table><thead><tr><th>Timestamp</th><th>Grade</th><th>Observed Behavior</th></tr></thead>"
        f"<tbody>{body_rows}</tbody></table>"
        f"</body></html>"
    )


def build_pdf_html(template: str, data: dict[str, Any]) -> str:
    """Render HTML for the requested PDF template and validate copy against FORBIDDEN_TERMS."""
    if template not in VALID_TEMPLATES:
        raise ValueError(f"Unsupported PDF template: {template}")
    if template == "fix_pack":
        rendered = _render_fix_pack_html(data)
    elif template == "proof_of_fix":
        rendered = _render_proof_of_fix_html(data)
    else:
        rendered = _render_audit_log_html(data)
    validate_observed_copy(rendered)
    return rendered


async def render_pdf(pool: BrowserPool, template: str, data: dict[str, Any]) -> bytes:
    """Render a SignalProof PDF using Playwright inside Semaphore(4) with context.close()."""
    rendered_html = build_pdf_html(template, data)
    async with pool.acquire_context() as context:
        page = await context.new_page()
        await page.set_content(rendered_html, wait_until="load")
        return await page.pdf(format="Letter", print_background=True)
