"""Playwright BrowserPool and deterministic 45s-bounded site scanner."""

from __future__ import annotations

import asyncio
import base64
import hashlib
import os
from contextlib import asynccontextmanager
from datetime import UTC, datetime
from typing import Any, AsyncIterator

from playwright.async_api import Browser, BrowserContext, Page, Playwright, async_playwright

from sidecar.fingerprinter import (
    GENERIC_REJECT_TEXTS,
    detect_cmp,
    detect_platform,
    get_reject_selectors,
)
from sidecar.guardrails import pci_scope_for_platform
from sidecar.health_rules import evaluate_health_rules
from sidecar.pci_collector import (
    check_mobile_cart_redirect,
    collect_pci_evidence,
    merge_pci_evidence,
)
from sidecar.scorer import build_observed_summary, score_scan
from sidecar.trackers import classify_requests

MAX_CONCURRENT_CONTEXTS = 4
SCAN_TIMEOUT_SECONDS = 45.0
GPC_INIT_SCRIPT = (
    "Object.defineProperty(navigator, 'globalPrivacyControl', "
    "{ get: () => true, configurable: true });"
)


class BrowserPool:
    """Shared Chromium instance with bounded concurrent BrowserContext semaphore."""

    def __init__(self, max_contexts: int = MAX_CONCURRENT_CONTEXTS) -> None:
        self.max_contexts = max_contexts
        self.semaphore = asyncio.Semaphore(max_contexts)
        self.active_contexts = 0
        self._playwright: Playwright | None = None
        self._browser: Browser | None = None

    @property
    def browser_ready(self) -> bool:
        return self._browser is not None and self._browser.is_connected()

    async def start(self) -> None:
        if self._browser is not None:
            return
        self._playwright = await async_playwright().start()
        self._browser = await self._playwright.chromium.launch(
            headless=True,
            args=["--no-sandbox", "--disable-dev-shm-usage"],
        )

    async def stop(self) -> None:
        if self._browser is not None:
            await self._browser.close()
            self._browser = None
        if self._playwright is not None:
            await self._playwright.stop()
            self._playwright = None

    @asynccontextmanager
    async def acquire_context(
        self,
        proxy_url: str | None = None,
    ) -> AsyncIterator[BrowserContext]:
        if not self.browser_ready:
            await self.start()
        assert self._browser is not None

        await self.semaphore.acquire()
        self.active_contexts += 1
        effective_proxy = proxy_url or os.environ.get("CA_PROXY_URL") or None
        ctx_kwargs: dict[str, Any] = {
            "viewport": {"width": 1280, "height": 800},
            "extra_http_headers": {"Sec-GPC": "1"},
        }
        if effective_proxy:
            ctx_kwargs["proxy"] = {"server": effective_proxy}

        context = await self._browser.new_context(**ctx_kwargs)
        await context.add_init_script(GPC_INIT_SCRIPT)
        try:
            yield context
        finally:
            try:
                await context.close()
            finally:
                self.active_contexts = max(0, self.active_contexts - 1)
                self.semaphore.release()


async def _capture_screenshot(page: Page) -> tuple[str, str]:
    png_bytes = await page.screenshot(type="png", full_page=False)
    digest = hashlib.sha256(png_bytes).hexdigest()
    encoded = base64.b64encode(png_bytes).decode("ascii")
    return encoded, digest


async def _try_click_selector(page: Page, selector: str) -> bool:
    try:
        loc = page.locator(selector).first
        if await loc.count() > 0 and await loc.is_visible():
            await loc.click(timeout=2000)
            return True
    except Exception:
        return False
    return False


async def _click_cmp_opt_out(page: Page, cmp_vendor: str | None) -> bool:
    for selector in get_reject_selectors(cmp_vendor):
        if await _try_click_selector(page, selector):
            return True
    for text in GENERIC_REJECT_TEXTS:
        if await _try_click_selector(page, f"button:has-text('{text}')"):
            return True
    return False


async def _execute_scan_steps(
    context: BrowserContext,
    url: str,
    domain: str,
    health_data_mode: bool,
) -> dict[str, Any]:
    page = await context.new_page()
    pre_requests: list[dict[str, str]] = []
    post_requests: list[dict[str, str]] = []
    opt_out_phase = False

    def _on_request(req: Any) -> None:
        entry = {"url": req.url, "referer": req.headers.get("referer", "")}
        if opt_out_phase:
            post_requests.append(entry)
        else:
            pre_requests.append(entry)

    page.on("request", _on_request)
    response = await page.goto(url, wait_until="networkidle", timeout=20000)
    await page.wait_for_timeout(400)

    response_headers = dict(response.headers) if response is not None else {}
    html = await page.content()
    before_b64, before_sha = await _capture_screenshot(page)

    platform = detect_platform(html, response_headers, url)
    cmp_vendor = detect_cmp(html)
    pci_merchant_managed = pci_scope_for_platform(platform)

    before_cookies = await context.cookies()
    try:
        before_ls = await page.evaluate("() => JSON.stringify(window.localStorage)")
    except Exception:
        before_ls = ""

    opt_out_phase = True
    cmp_opt_out_clicked = await _click_cmp_opt_out(page, cmp_vendor)
    await page.wait_for_timeout(1200)

    if cmp_opt_out_clicked:
        after_cookies = await context.cookies()
        try:
            after_ls = await page.evaluate("() => JSON.stringify(window.localStorage)")
        except Exception:
            after_ls = ""
        if after_cookies != before_cookies or after_ls != before_ls:
            try:
                await page.reload(wait_until="networkidle", timeout=10000)
                await page.wait_for_timeout(500)
            except Exception:
                pass

    after_b64, after_sha = await _capture_screenshot(page)

    landing_pci = await collect_pci_evidence(page, page.url, response_headers)
    mobile_cart_ok, checkout_pci = await check_mobile_cart_redirect(context, url)
    pci_evidence = merge_pci_evidence(landing_pci, checkout_pci)

    pre_hits = classify_requests([r["url"] for r in pre_requests])
    post_hits = classify_requests([r["url"] for r in post_requests])
    health_findings = evaluate_health_rules(
        page.url,
        pre_requests + post_requests,
        enabled=health_data_mode,
    )
    health_count = len(health_findings)

    grade = score_scan(
        post_opt_out_trackers=post_hits,
        pre_consent_trackers=pre_hits,
        cmp_vendor=cmp_vendor,
        pci_merchant_managed=pci_merchant_managed,
        pci_evidence=pci_evidence,
        health_rules_triggered=health_count,
    )
    summary = build_observed_summary(
        domain=domain,
        platform=platform,
        cmp_vendor=cmp_vendor,
        grade=grade,
        post_opt_out_trackers=post_hits,
        pci_merchant_managed=pci_merchant_managed,
        pci_evidence=pci_evidence,
        health_rules_triggered=health_count,
    )

    return {
        "domain": domain,
        "url": url,
        "platform": platform,
        "cmp_vendor": cmp_vendor,
        "cmp_opt_out_clicked": cmp_opt_out_clicked,
        "pci_merchant_managed": pci_merchant_managed,
        "grade": grade,
        "observed_summary": summary,
        "pre_consent_trackers": pre_hits,
        "post_opt_out_trackers": post_hits,
        "pci_evidence": pci_evidence,
        "health_rules_triggered": health_count,
        "health_findings": health_findings,
        "before_screenshot_b64": before_b64,
        "before_screenshot_sha256": before_sha,
        "after_screenshot_b64": after_b64,
        "after_screenshot_sha256": after_sha,
        "mobile_cart_redirect_ok": mobile_cart_ok,
        "scanned_at": datetime.now(UTC).isoformat(),
    }


async def scan_site(
    pool: BrowserPool,
    url: str,
    domain: str,
    health_data_mode: bool = False,
    proxy_url: str | None = None,
    timeout_seconds: float = SCAN_TIMEOUT_SECONDS,
) -> dict[str, Any]:
    """Scan a site within Semaphore(4) and a hard timeout, guaranteeing context.close()."""
    async with pool.acquire_context(proxy_url=proxy_url) as context:
        return await asyncio.wait_for(
            _execute_scan_steps(context, url, domain, health_data_mode),
            timeout=timeout_seconds,
        )
