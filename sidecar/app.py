"""FastAPI application for SignalProof Playwright sidecar."""

from __future__ import annotations

import asyncio
import os
import resource
import sys
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any, AsyncIterator

from fastapi import FastAPI, HTTPException, Response
from pydantic import BaseModel, Field

from sidecar.pdf_renderer import render_pdf
from sidecar.scanner import MAX_CONCURRENT_CONTEXTS, BrowserPool, scan_site

pool = BrowserPool(max_contexts=MAX_CONCURRENT_CONTEXTS)


def get_rss_mb() -> float:
    """Return current process resident set size in MiB using stdlib only."""
    statm = Path("/proc/self/statm")
    if statm.exists():
        pages = int(statm.read_text(encoding="utf-8").split()[1])
        return round((pages * os.sysconf("SC_PAGE_SIZE")) / (1024 * 1024), 2)
    usage = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
    divisor = (1024 * 1024) if sys.platform == "darwin" else 1024
    return round(usage / divisor, 2)


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
    await pool.start()
    try:
        yield
    finally:
        await pool.stop()


app = FastAPI(title="SignalProof Sidecar", version="0.1.0", lifespan=lifespan)


class ScanRequest(BaseModel):
    url: str | None = None
    canonical_url: str | None = None
    domain: str
    health_data_mode: bool = False
    proxy_url: str | None = None


class RenderPdfRequest(BaseModel):
    template: str | None = None
    kind: str | None = None
    data: dict[str, Any] = Field(default_factory=dict)
    title: str | None = None
    domain: str | None = None
    report_token: str | None = None
    grade: str | None = None
    platform: str | None = None
    observed_summary: str | None = None
    html_body: str | None = None
    post_opt_out_trackers: list[dict[str, Any]] = Field(default_factory=list)
    scripts: list[dict[str, Any]] = Field(default_factory=list)


def _enrich_scan_response(raw: dict[str, Any]) -> dict[str, Any]:
    """Attach control-plane wire fields while preserving native sidecar fields."""
    pre = raw.get("pre_consent_trackers", [])
    post = raw.get("post_opt_out_trackers", [])
    pci = raw.get("pci_evidence", {})
    scripts = pci.get("scripts", [])
    csp_present = bool(pci.get("csp_present", False))
    trackers = [
        {
            "name": t.get("vendor", "unknown"),
            "url": t.get("url", ""),
            "category": t.get("category", "ad_pixel"),
            "phase": "pre_consent",
            "initiator": "",
        }
        for t in pre
    ] + [
        {
            "name": t.get("vendor", "unknown"),
            "url": t.get("url", ""),
            "category": t.get("category", "ad_pixel"),
            "phase": "post_opt_out",
            "initiator": "",
        }
        for t in post
    ]
    script_ev = [
        {
            "url": s.get("src") or s.get("script_url", ""),
            "sha256": s.get("sha256") or s.get("sha256_hex") or "",
            "sri_present": bool(s.get("sri_present", False)),
            "sri_integrity": s.get("sri_value"),
            "csp_covered": csp_present,
            "first_seen_at": raw.get("scanned_at", ""),
        }
        for s in scripts
    ]
    raw["opt_out_clicked"] = bool(raw.get("cmp_opt_out_clicked", False))
    raw["gpc_sent"] = True
    raw["pre_consent_tracker_count"] = len(pre)
    raw["post_optout_tracker_count"] = len(post)
    raw["pci_script_count"] = len(scripts)
    raw["missing_sri_count"] = sum(1 for s in scripts if not s.get("sri_present"))
    raw["csp_present"] = csp_present
    raw["evidence"] = {
        "trackers": trackers,
        "scripts": script_ev,
        "csp_header": pci.get("csp_header"),
        "health_signals": [f.get("rule_id", "") for f in raw.get("health_findings", [])],
    }
    return raw


@app.get("/healthz")
async def healthz() -> dict[str, Any]:
    rss = get_rss_mb()
    return {
        "status": "ok",
        "active_contexts": pool.active_contexts,
        "max_contexts": pool.max_contexts,
        "browser_ready": pool.browser_ready,
        "rss_mb": rss,
        "memory_mb": rss,
    }


@app.post("/scan")
async def scan_endpoint(req: ScanRequest) -> dict[str, Any]:
    target_url = req.url or req.canonical_url
    if not target_url:
        raise HTTPException(status_code=422, detail="Either url or canonical_url is required")
    try:
        res = await scan_site(
            pool=pool,
            url=target_url,
            domain=req.domain,
            health_data_mode=req.health_data_mode,
            proxy_url=req.proxy_url,
        )
        return _enrich_scan_response(res)
    except asyncio.TimeoutError as exc:
        raise HTTPException(status_code=504, detail="Scan timed out after 45s") from exc
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@app.post("/render-pdf")
async def render_pdf_endpoint(req: RenderPdfRequest) -> Response:
    template = req.template or req.kind or "fix_pack"
    data = dict(req.data)
    if not data:
        data = {
            "domain": req.domain or "example.com",
            "report_token": req.report_token or "",
            "grade": req.grade,
            "platform": req.platform,
            "observed_summary": req.observed_summary or "",
            "title": req.title or "",
            "html_body": req.html_body or "",
            "post_opt_out_trackers": req.post_opt_out_trackers,
            "scripts": req.scripts,
        }
    try:
        pdf_bytes = await render_pdf(pool=pool, template=template, data=data)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    return Response(content=pdf_bytes, media_type="application/pdf")
