"""PCI script inventory collector, CSP inspector, and mobile cart redirect checker."""

from __future__ import annotations

import hashlib
from typing import Any
from urllib.parse import urljoin, urlparse

import httpx
from playwright.async_api import BrowserContext, Page

MOBILE_VIEWPORT = {"width": 390, "height": 844}


def _sha256_hex(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def inspect_csp_headers(headers: dict[str, str]) -> dict[str, Any]:
    """Inspect response headers for Content-Security-Policy and script-src directive."""
    lower_headers = {k.lower(): v for k, v in headers.items()}
    csp = lower_headers.get("content-security-policy", "")
    if not csp:
        return {"csp_present": False, "csp_has_script_src": False, "csp_header": None}
    return {
        "csp_present": True,
        "csp_has_script_src": "script-src" in csp.lower(),
        "csp_header": csp,
    }


def _is_third_party(script_url: str, page_host: str) -> bool:
    if not script_url:
        return False
    script_host = (urlparse(script_url).hostname or "").lower()
    if not script_host or not page_host:
        return False
    return script_host != page_host and not script_host.endswith(f".{page_host}")


async def _fetch_script_sha256(client: httpx.AsyncClient, script_url: str) -> str | None:
    try:
        resp = await client.get(script_url, timeout=5.0, follow_redirects=True)
        if resp.status_code < 400:
            return _sha256_hex(resp.content)
    except Exception:
        return None
    return None


async def _extract_raw_scripts(page: Page) -> list[dict[str, Any]]:
    return await page.evaluate(
        """() => Array.from(document.querySelectorAll('script')).map(s => ({
            src: s.getAttribute('src') || '',
            inline_text: s.src ? '' : (s.textContent || ''),
            integrity: s.getAttribute('integrity') || null,
            crossorigin: s.getAttribute('crossorigin') || null
        }))"""
    )


async def collect_pci_evidence(
    page: Page,
    page_url: str,
    response_headers: dict[str, str],
) -> dict[str, Any]:
    """Collect script SHA-256 digests, SRI/crossorigin attributes, and CSP header flags."""
    csp_flags = inspect_csp_headers(response_headers)
    raw_scripts = await _extract_raw_scripts(page)
    page_host = (urlparse(page_url).hostname or "").lower()
    scripts: list[dict[str, Any]] = []

    async with httpx.AsyncClient() as client:
        for item in raw_scripts:
            raw_src = item.get("src") or ""
            resolved_src = urljoin(page_url, raw_src) if raw_src else "inline"
            if raw_src:
                digest = await _fetch_script_sha256(client, resolved_src)
                third_party = _is_third_party(resolved_src, page_host)
            else:
                digest = _sha256_hex((item.get("inline_text") or "").encode("utf-8"))
                third_party = False

            sri_value = item.get("integrity")
            scripts.append(
                {
                    "src": resolved_src,
                    "sha256": digest,
                    "sri_present": bool(sri_value),
                    "sri_value": sri_value,
                    "crossorigin": item.get("crossorigin"),
                    "third_party": third_party,
                }
            )

    return {
        "csp_present": csp_flags["csp_present"],
        "csp_has_script_src": csp_flags["csp_has_script_src"],
        "csp_header": csp_flags["csp_header"],
        "scripts": scripts,
    }


def merge_pci_evidence(
    primary: dict[str, Any],
    secondary: dict[str, Any] | None,
) -> dict[str, Any]:
    """Merge checkout-page PCI scripts/CSP into landing-page PCI evidence without duplicates."""
    if not secondary:
        return primary
    merged_scripts: list[dict[str, Any]] = []
    seen: set[tuple[str, str]] = set()
    for item in [*(secondary.get("scripts") or []), *(primary.get("scripts") or [])]:
        key = (str(item.get("src") or ""), str(item.get("sha256") or ""))
        if key not in seen:
            seen.add(key)
            merged_scripts.append(item)
    return {
        "csp_present": bool(primary.get("csp_present") or secondary.get("csp_present")),
        "csp_has_script_src": bool(
            primary.get("csp_has_script_src") or secondary.get("csp_has_script_src")
        ),
        "csp_header": secondary.get("csp_header") or primary.get("csp_header"),
        "scripts": merged_scripts,
    }


async def check_mobile_cart_redirect(
    context: BrowserContext,
    base_url: str,
) -> tuple[bool, dict[str, Any] | None]:
    """Verify /checkout or /cart reachability in 390x844 mobile viewport and capture checkout PCI evidence."""
    mobile_page = await context.new_page()
    try:
        await mobile_page.set_viewport_size(MOBILE_VIEWPORT)
        for path in ("/checkout", "/cart"):
            target = urljoin(base_url, path)
            resp = await mobile_page.goto(target, wait_until="domcontentloaded", timeout=8000)
            if resp is not None and resp.status < 400:
                headers = dict(resp.headers)
                checkout_pci = await collect_pci_evidence(mobile_page, mobile_page.url, headers)
                return True, checkout_pci
        ok = await _try_add_to_cart_button(mobile_page, base_url)
        if ok:
            checkout_pci = await collect_pci_evidence(mobile_page, mobile_page.url, {})
            return True, checkout_pci
        return False, None
    except Exception:
        return False, None
    finally:
        await mobile_page.close()


async def _try_add_to_cart_button(page: Page, base_url: str) -> bool:
    resp = await page.goto(base_url, wait_until="domcontentloaded", timeout=8000)
    if resp is None or resp.status >= 400:
        return False
    btn = page.locator("button:has-text('Add to Cart'), a[href*='/cart'], a[href*='/checkout']")
    if await btn.count() == 0:
        return False
    await btn.first.click(timeout=3000)
    return True
