#!/usr/bin/env python3
"""Playwright E2E verification suite for CommandDesk."""

from __future__ import annotations

import argparse
import json
import sys
import time
import urllib.request
from typing import Any

from playwright.sync_api import Page, sync_playwright


def attach_error_listeners(page: Page, errors: list[str]) -> None:
    def on_console(msg: Any) -> None:
        if msg.type == "error":
            errors.append(f"console.error: {msg.text}")

    def on_pageerror(err: Any) -> None:
        errors.append(f"pageerror: {err}")

    page.on("console", on_console)
    page.on("pageerror", on_pageerror)


def assert_instant_filter_latency(page: Page) -> float:
    page.wait_for_selector('[data-testid="issue-search-input"], input[placeholder*="Filter"], input[type="search"]', timeout=10000)
    search_sel = '[data-testid="issue-search-input"]'
    if page.locator(search_sel).count() == 0:
        search_sel = 'input[placeholder*="Filter"], input[type="search"]'
    elapsed_ms: float = page.evaluate(
        """(sel) => {
            const el = document.querySelector(sel);
            if (!el) return 9999;
            const t0 = performance.now();
            const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
            setter.call(el, 'CD-500');
            el.dispatchEvent(new Event('input', { bubbles: true }));
            el.dispatchEvent(new Event('change', { bubbles: true }));
            return performance.now() - t0;
        }""",
        search_sel,
    )
    if elapsed_ms >= 100.0:
        raise AssertionError(f"1,000-issue filter latency {elapsed_ms:.2f}ms >= 100ms")
    # Clear search filter
    page.fill(search_sel, "")
    return elapsed_ms


def assert_kanban_drag_and_drop(page: Page) -> None:
    page.keyboard.press("b")
    card = page.locator('[data-testid="kanban-card-CD-6"]')
    target_col = page.locator('[data-testid="kanban-column-in_progress"]')
    card.wait_for(state="visible", timeout=5000)
    target_col.wait_for(state="visible", timeout=5000)
    card.drag_to(target_col)
    page.wait_for_timeout(400)
    page.reload(wait_until="networkidle")
    page.keyboard.press("b")
    persisted = target_col.locator('[data-testid="kanban-card-CD-6"]')
    persisted.wait_for(state="visible", timeout=5000)


def assert_milestone_auto_default(page: Page) -> None:
    page.keyboard.press("m")
    btn = page.locator('[data-testid="btn-new-milestone"]')
    btn.wait_for(state="visible", timeout=5000)
    btn.click()
    start_input = page.locator('[data-testid="milestone-start-input"]')
    target_input = page.locator('[data-testid="milestone-target-input"]')
    start_input.wait_for(state="visible", timeout=5000)
    start_input.fill("2026-12-14")
    target_val = target_input.input_value()
    if target_val != "2026-12-28":
        raise AssertionError(f"Expected milestone-target-input == 2026-12-28, got {target_val!r}")
    name_input = page.locator('[data-testid="milestone-name-input"]')
    if name_input.count() > 0:
        name_input.fill("Sprint E2E Auto")
    submit_btn = page.locator('[data-testid="btn-submit-milestone"], button[type="submit"]').first
    submit_btn.click()
    page.wait_for_timeout(300)


def assert_keyboard_shortcuts(page: Page) -> None:
    page.keyboard.press("l")
    page.wait_for_timeout(150)
    # Cmd+K command palette
    page.keyboard.press("Meta+k")
    page.wait_for_selector('[data-testid="cmdk-modal"], [role="dialog"]', timeout=3000)
    page.keyboard.press("Escape")
    # Navigation & view shortcuts
    for key in ("b", "p", "s", "l"):
        page.keyboard.press(key)
        page.wait_for_timeout(100)
    # J/K row selection + Enter to open drawer + Esc to close
    page.keyboard.press("j")
    page.keyboard.press("k")
    page.keyboard.press("j")
    page.keyboard.press("Enter")
    page.wait_for_selector('[data-testid="issue-drawer"]', timeout=3000)
    page.keyboard.press("Escape")
    # C to open create modal then Esc
    page.keyboard.press("c")
    page.wait_for_selector('[data-testid="create-issue-modal"], [role="dialog"]', timeout=3000)
    page.keyboard.press("Escape")


def assert_mcp_live_push(page: Page, base_url: str) -> float:
    page.keyboard.press("l")
    page.wait_for_timeout(150)
    rpc_payload = {
        "jsonrpc": "2.0",
        "id": 99,
        "method": "tools/call",
        "params": {
            "name": "save_issue",
            "arguments": {
                "title": "MCP Live Push Sentinel",
                "state": "todo",
                "priority": 1,
            },
        },
    }
    req = urllib.request.Request(
        f"{base_url.rstrip('/')}/mcp",
        data=json.dumps(rpc_payload).encode("utf-8"),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    t0 = time.perf_counter()
    with urllib.request.urlopen(req, timeout=5) as resp:
        body = json.loads(resp.read().decode("utf-8"))
        if "error" in body:
            raise AssertionError(f"MCP save_issue failed: {body['error']}")
    page.get_by_text("MCP Live Push Sentinel").first.wait_for(state="visible", timeout=1000)
    elapsed_ms = (time.perf_counter() - t0) * 1000.0
    if elapsed_ms >= 1000.0:
        raise AssertionError(f"MCP SSE live push took {elapsed_ms:.1f}ms >= 1000ms")
    return elapsed_ms


def run_suite(base_url: str) -> dict[str, Any]:
    errors: list[str] = []
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        context = browser.new_context(viewport={"width": 1440, "height": 900})
        page = context.new_page()
        attach_error_listeners(page, errors)
        page.goto(base_url, wait_until="networkidle")

        filter_ms = assert_instant_filter_latency(page)
        assert_kanban_drag_and_drop(page)
        assert_milestone_auto_default(page)
        assert_keyboard_shortcuts(page)
        sse_ms = assert_mcp_live_push(page, base_url)

        browser.close()

    if errors:
        raise AssertionError("Browser errors detected:\n" + "\n".join(errors))
    return {
        "status": "passed",
        "filter_latency_ms": round(filter_ms, 2),
        "mcp_sse_latency_ms": round(sse_ms, 2),
        "errors": 0,
    }


def main() -> int:
    parser = argparse.ArgumentParser(description="CommandDesk Playwright E2E suite")
    parser.add_argument("--url", default="http://127.0.0.1:4141", help="CommandDesk base URL")
    args = parser.parse_args()
    try:
        summary = run_suite(args.url)
        print(json.dumps(summary, indent=2))
        return 0
    except Exception as exc:
        print(json.dumps({"status": "failed", "error": str(exc)}, indent=2), file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
