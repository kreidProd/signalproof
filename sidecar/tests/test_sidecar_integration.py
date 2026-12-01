"""Integration tests using a real local HTTP fixture server and Playwright Chromium."""

from __future__ import annotations

import asyncio
import base64
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any
from unittest.mock import AsyncMock

import httpx
import pytest

from sidecar.app import app, pool
from sidecar.guardrails import contains_forbidden_terms
from sidecar.pdf_renderer import render_pdf
from sidecar.scanner import MAX_CONCURRENT_CONTEXTS, BrowserPool, scan_site

WOO_ONETRUST_HTML = """<!doctype html>
<html>
<head>
  <title>WooCommerce Store</title>
  <meta name="generator" content="WooCommerce 9.0" />
  <script src="/wp-content/plugins/woocommerce/assets/js/frontend.js"></script>
  <script src="http://localhost:{port}/thirdparty-checkout.js"></script>
</head>
<body>
  <h1>Checkout</h1>
  <div id="onetrust-banner-sdk">
    <button id="onetrust-reject-all-handler" onclick="optOut()">Reject All</button>
  </div>
  <a href="/cart">View Cart</a>
  <script>
    function firePixels() {{
      fetch('/beacon/connect.facebook.net/tr?id=111');
      fetch('/beacon/analytics.tiktok.com/pixel?id=222');
      fetch('/beacon/googleadservices.com/pagead/conversion/333');
      fetch('/beacon/snap.licdn.com/insight?id=444');
    }}
    firePixels();
    function optOut() {{
      document.getElementById('onetrust-banner-sdk').style.display = 'none';
      firePixels();
    }}
  </script>
</body>
</html>
"""

SHOPIFY_CLEAN_HTML = """<!doctype html>
<html>
<head>
  <title>Shopify Store</title>
  <script src="/cdn.shopify.com/s/files/theme.js"
          integrity="sha256-abc" crossorigin="anonymous"></script>
</head>
<body>
  <h1>Shopify Shop</h1>
  <div class="cky-consent-container">
    <button class="cky-btn-reject" onclick="haltPixels()">Reject All</button>
  </div>
  <a href="/checkout">Checkout</a>
  <script>
    let optedOut = false;
    fetch('/beacon/connect.facebook.net/tr?id=pre');
    function haltPixels() {{
      optedOut = true;
      document.querySelector('.cky-consent-container').style.display = 'none';
    }}
  </script>
</body>
</html>
"""

HEALTH_GLP1_HTML = """<!doctype html>
<html>
<head><title>Wellness Intake</title></head>
<body>
  <h1>GLP-1 Intake</h1>
  <a href="/checkout">Continue</a>
  <script>
    fetch('/beacon/connect.facebook.net/tr?ev=PageView');
  </script>
</body>
</html>
"""


class _FixtureHandler(BaseHTTPRequestHandler):
    def log_message(self, format: str, *args: Any) -> None:
        return

    def do_GET(self) -> None:
        port = self.server.server_port
        if self.path.startswith("/beacon/"):
            self._send(200, "application/json", b'{"ok":true}')
            return
        if self.path == "/woo":
            self._send(200, "text/html", WOO_ONETRUST_HTML.format(port=port).encode())
            return
        if self.path == "/shopify":
            self._send(
                200,
                "text/html",
                SHOPIFY_CLEAN_HTML.encode(),
                headers={
                    "x-shopid": "998877",
                    "Content-Security-Policy": "default-src 'self'; script-src 'self'",
                },
            )
            return
        if self.path.startswith("/glp-1-intake"):
            self._send(200, "text/html", HEALTH_GLP1_HTML.encode())
            return
        if self.path in ("/cart", "/checkout"):
            self._send(200, "text/html", b"<html><body><h1>Cart / Checkout</h1></body></html>")
            return
        if self.path == "/slow":
            import time

            time.sleep(1.5)
            self._send(200, "text/html", b"<html><body>slow</body></html>")
            return
        if self.path.endswith(".js"):
            self._send(200, "application/javascript", b"console.log('fixture-js');")
            return
        self._send(404, "text/plain", b"not found")

    def _send(
        self,
        code: int,
        ctype: str,
        body: bytes,
        headers: dict[str, str] | None = None,
    ) -> None:
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        for k, v in (headers or {}).items():
            self.send_header(k, v)
        self.end_headers()
        self.wfile.write(body)


@pytest.fixture(scope="module")
def fixture_server() -> str:
    server = ThreadingHTTPServer(("127.0.0.1", 0), _FixtureHandler)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    yield f"http://127.0.0.1:{server.server_port}"
    server.shutdown()
    server.server_close()


async def test_woo_onetrust_grade_a_and_screenshots(fixture_server: str) -> None:
    test_pool = BrowserPool(max_contexts=MAX_CONCURRENT_CONTEXTS)
    await test_pool.start()
    try:
        res = await scan_site(test_pool, f"{fixture_server}/woo", "woo-example.test")
        assert res["platform"] == "woocommerce"
        assert res["cmp_vendor"] == "OneTrust"
        assert res["cmp_opt_out_clicked"] is True
        assert res["pci_merchant_managed"] is True
        assert res["grade"] == "A"
        assert len(res["post_opt_out_trackers"]) == 4
        assert res["mobile_cart_redirect_ok"] is True
        assert len(base64.b64decode(res["before_screenshot_b64"])) > 100
        assert len(base64.b64decode(res["after_screenshot_b64"])) > 100
        assert len(res["before_screenshot_sha256"]) == 64
        assert len(res["after_screenshot_sha256"]) == 64
        assert len(res["pci_evidence"]["scripts"]) >= 2
        assert contains_forbidden_terms(res["observed_summary"]) == []
    finally:
        await test_pool.stop()


async def test_shopify_locked_checkout_grade_clean(fixture_server: str) -> None:
    test_pool = BrowserPool(max_contexts=MAX_CONCURRENT_CONTEXTS)
    await test_pool.start()
    try:
        res = await scan_site(test_pool, f"{fixture_server}/shopify", "shop-example.test")
        assert res["platform"] == "shopify"
        assert res["cmp_vendor"] == "CookieYes"
        assert res["cmp_opt_out_clicked"] is True
        assert res["pci_merchant_managed"] is False
        assert res["post_opt_out_trackers"] == []
        assert res["grade"] == "Clean"
    finally:
        await test_pool.stop()


async def test_health_wellness_glp1_intake_grade_a(fixture_server: str) -> None:
    test_pool = BrowserPool(max_contexts=MAX_CONCURRENT_CONTEXTS)
    await test_pool.start()
    try:
        res = await scan_site(
            test_pool,
            f"{fixture_server}/glp-1-intake",
            "wellness-example.test",
            health_data_mode=True,
        )
        assert res["health_rules_triggered"] >= 1
        assert res["grade"] == "A"
        assert contains_forbidden_terms(res["observed_summary"]) == []
        for finding in res["health_findings"]:
            assert contains_forbidden_terms(finding["summary"]) == []
            assert "hipaa" not in finding["summary"].lower()
            assert "FTC Act Section 5" in finding["framework"]
    finally:
        await test_pool.stop()


async def test_timeout_cleanup_closes_context_and_restores_semaphore(
    fixture_server: str,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    test_pool = BrowserPool(max_contexts=MAX_CONCURRENT_CONTEXTS)
    await test_pool.start()
    close_spy = AsyncMock()
    orig_new_context = test_pool._browser.new_context  # type: ignore[union-attr]

    async def tracked_new_context(**kwargs: Any) -> Any:
        ctx = await orig_new_context(**kwargs)
        orig_close = ctx.close

        async def wrapped_close() -> None:
            await close_spy()
            await orig_close()

        ctx.close = wrapped_close  # type: ignore[method-assign]
        return ctx

    monkeypatch.setattr(test_pool._browser, "new_context", tracked_new_context)
    try:
        with pytest.raises(asyncio.TimeoutError):
            await scan_site(
                test_pool,
                f"{fixture_server}/slow",
                "slow-example.test",
                timeout_seconds=0.1,
            )
        assert close_spy.await_count == 1
        assert test_pool.active_contexts == 0
        assert test_pool.semaphore._value == MAX_CONCURRENT_CONTEXTS
    finally:
        await test_pool.stop()


async def test_all_three_pdf_templates_magic_bytes() -> None:
    test_pool = BrowserPool(max_contexts=MAX_CONCURRENT_CONTEXTS)
    await test_pool.start()
    try:
        for tpl in ("fix_pack", "proof_of_fix", "audit_log"):
            pdf_bytes = await render_pdf(
                test_pool,
                tpl,
                {
                    "domain": "example.test",
                    "grade": "A",
                    "platform": "woocommerce",
                    "observed_summary": "Observed third-party pixel requests after opt-out.",
                    "entries": [
                        {
                            "scanned_at": "2026-11-30T00:00:00Z",
                            "grade": "Clean",
                            "observed_summary": "No post-opt-out requests observed.",
                        }
                    ],
                },
            )
            assert pdf_bytes.startswith(b"%PDF-1.")
            assert test_pool.active_contexts == 0
    finally:
        await test_pool.stop()


async def test_fastapi_endpoints(fixture_server: str) -> None:
    await pool.start()
    try:
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            health = await client.get("/healthz")
            assert health.status_code == 200
            hdata = health.json()
            assert hdata["status"] == "ok"
            assert hdata["max_contexts"] == 4
            assert hdata["browser_ready"] is True

            scan_resp = await client.post(
                "/scan",
                json={"url": f"{fixture_server}/shopify", "domain": "shop.test"},
            )
            assert scan_resp.status_code == 200
            assert scan_resp.json()["grade"] == "Clean"

            pdf_resp = await client.post(
                "/render-pdf",
                json={"template": "fix_pack", "data": {"domain": "shop.test", "grade": "Clean"}},
            )
            assert pdf_resp.status_code == 200
            assert pdf_resp.headers["content-type"] == "application/pdf"
            assert pdf_resp.content.startswith(b"%PDF-1.")
    finally:
        await pool.stop()
