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


def wait_for_app_ready(page: Page) -> None:
    page.wait_for_selector('[data-testid="nav-all"]', timeout=15000)
    page.wait_for_selector('[data-testid="instant-filter-input"]', timeout=15000)


def assert_instant_filter_latency(page: Page) -> float:
    page.locator('[data-testid="nav-all"]').click()
    page.locator('[data-testid="btn-view-list"]').click()
    search_sel = '[data-testid="instant-filter-input"]'
    page.wait_for_selector(search_sel, timeout=10000)

    # Verify '/' focuses instant-filter-input
    page.keyboard.press("/")
    focused_test_id = page.evaluate(
        "() => document.activeElement?.getAttribute('data-testid') || ''"
    )
    if focused_test_id != "instant-filter-input":
        raise AssertionError(f"Expected '/' to focus instant-filter-input, got {focused_test_id!r}")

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
    page.locator('[data-testid="issue-row-CD-500"]').wait_for(state="visible", timeout=3000)
    if elapsed_ms >= 100.0:
        raise AssertionError(f"1,000-issue filter latency {elapsed_ms:.2f}ms >= 100ms")

    page.fill(search_sel, "")
    page.evaluate("() => document.activeElement?.blur()")
    return elapsed_ms


def drag_card_with_pointer(page: Page, card_sel: str, col_sel: str) -> None:
    card = page.locator(card_sel).first
    col = page.locator(col_sel).first
    card.wait_for(state="visible", timeout=5000)
    col.wait_for(state="visible", timeout=5000)
    card_box = card.bounding_box()
    col_box = col.bounding_box()
    if not card_box or not col_box:
        raise AssertionError("Missing bounding box for Kanban drag-and-drop")
    sx = card_box["x"] + card_box["width"] / 2.0
    sy = card_box["y"] + card_box["height"] / 2.0
    tx = col_box["x"] + col_box["width"] / 2.0
    ty = col_box["y"] + min(140.0, col_box["height"] / 2.0)
    page.mouse.move(sx, sy)
    page.mouse.down()
    page.mouse.move(sx + 8.0, sy, steps=3)
    page.mouse.move(tx, ty, steps=15)
    page.mouse.up()


def assert_kanban_drag_and_drop(page: Page) -> None:
    page.locator('[data-testid="nav-all"]').click()
    if page.locator('[data-testid="kanban-column-todo"]').count() == 0:
        page.keyboard.press("b")
    target_col = page.locator('[data-testid="kanban-column-in_progress"]')
    drag_card_with_pointer(page, '[data-testid="kanban-card-CD-1"]', '[data-testid="kanban-column-in_progress"]')
    target_col.locator('[data-testid="kanban-card-CD-1"]').wait_for(state="visible", timeout=5000)
    page.wait_for_timeout(400)

    page.reload(wait_until="domcontentloaded")
    page.wait_for_selector('[data-testid="nav-all"]', timeout=15000)
    if page.locator('[data-testid="kanban-column-in_progress"]').count() == 0:
        page.locator('[data-testid="btn-view-board"]').click()
    target_col = page.locator('[data-testid="kanban-column-in_progress"]')
    target_col.locator('[data-testid="kanban-card-CD-1"]').wait_for(state="visible", timeout=5000)


def assert_milestone_auto_default(page: Page) -> None:
    btn = page.locator('[data-testid="btn-new-milestone"]')
    btn.wait_for(state="visible", timeout=5000)
    btn.click()
    page.locator('[data-testid="milestone-modal"]').wait_for(state="visible", timeout=5000)

    start_input = page.locator('[data-testid="milestone-start-input"]')
    target_input = page.locator('[data-testid="milestone-target-input"]')
    start_input.fill("2026-12-14")
    target_val = target_input.input_value()
    if target_val != "2026-12-28":
        raise AssertionError(f"Expected milestone-target-input == 2026-12-28, got {target_val!r}")

    page.locator('[data-testid="milestone-name-input"]').fill("Sprint E2E Auto")
    page.locator('[data-testid="milestone-submit-btn"]').click()
    page.locator('[data-testid="milestone-modal"]').wait_for(state="hidden", timeout=5000)

    page.locator('[data-testid="nav-timeline"]').click()
    page.locator('[data-testid="milestones-timeline"]').wait_for(state="visible", timeout=5000)
    page.get_by_text("Sprint E2E Auto").first.wait_for(state="visible", timeout=5000)


def assert_keyboard_shortcuts(page: Page) -> None:
    page.locator('[data-testid="nav-all"]').click()
    page.locator('[data-testid="btn-view-list"]').click()
    page.locator('[data-testid^="issue-row-"]').first.wait_for(state="visible", timeout=5000)
    page.evaluate("() => document.activeElement?.blur()")

    # Cmd+K palette
    page.keyboard.press("Meta+k")
    page.locator('[data-testid="command-palette"]').wait_for(state="visible", timeout=3000)
    page.keyboard.press("Escape")
    page.locator('[data-testid="command-palette"]').wait_for(state="hidden", timeout=3000)

    # J/K row selection
    page.keyboard.press("j")
    page.keyboard.press("j")
    page.keyboard.press("k")
    page.locator('[data-testid^="issue-row-"][data-selected="true"]').first.wait_for(state="visible", timeout=3000)

    # S, P, L pickers
    for key, testid in [("s", "status-picker"), ("p", "priority-picker"), ("l", "label-picker")]:
        page.keyboard.press(key)
        page.locator(f'[data-testid="{testid}"]').wait_for(state="visible", timeout=3000)
        page.keyboard.press("Escape")
        page.locator(f'[data-testid="{testid}"]').wait_for(state="hidden", timeout=3000)

    # Enter opens drawer, Escape closes
    page.keyboard.press("Enter")
    page.locator('[data-testid="issue-drawer"]').wait_for(state="visible", timeout=3000)
    page.keyboard.press("Escape")
    page.locator('[data-testid="issue-drawer"]').wait_for(state="hidden", timeout=3000)

    # C opens quick-create, Escape closes
    page.keyboard.press("c")
    page.locator('[data-testid="quick-create-modal"]').wait_for(state="visible", timeout=3000)
    page.keyboard.press("Escape")
    page.locator('[data-testid="quick-create-modal"]').wait_for(state="hidden", timeout=3000)

    # B toggles Board and back to List
    page.keyboard.press("b")
    page.locator('[data-testid="kanban-column-todo"]').wait_for(state="visible", timeout=3000)
    page.keyboard.press("b")
    page.locator('[data-testid^="issue-row-"]').first.wait_for(state="visible", timeout=3000)


def assert_mcp_live_push(page: Page, base_url: str) -> float:
    page.locator('[data-testid="nav-all"]').click()
    page.locator('[data-testid="btn-view-list"]').click()
    page.locator('[data-testid^="issue-row-"]').first.wait_for(state="visible", timeout=5000)

    rpc_payload = {
        "jsonrpc": "2.0",
        "id": 99,
        "method": "tools/call",
        "params": {
            "name": "save_issue",
            "arguments": {
                "title": "MCP Live Push Sentinel",
                "state": "todo",
                "priority": 4,
                "sort_order": -100.0,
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


def assert_triage_and_command_center(page: Page) -> None:
    page.locator('[data-testid="btn-auto-triage"]').click()
    page.wait_for_timeout(300)

    page.locator('[data-testid="nav-command-center"]').click()
    page.locator('[data-testid="agent-command-center"]').wait_for(state="visible", timeout=5000)
    page.locator('[data-testid="kpi-strip"]').wait_for(state="visible", timeout=5000)

    badge = page.locator('[data-testid="badge-needs-input"]')
    before_count = int(badge.inner_text().strip())

    page.locator('[data-testid="killswitch-scanner"]').click()
    page.wait_for_timeout(250)
    page.locator('[data-testid="btn-create-blocked-issue-0"]').click()
    page.wait_for_timeout(400)

    after_count = int(badge.inner_text().strip())
    if after_count <= before_count:
        raise AssertionError(f"Expected badge-needs-input to increment from {before_count}, got {after_count}")


def assert_reboot_ops_workspace(page: Page, base_url: str) -> None:
    page.locator('[data-testid="ws-reboot-ops"]').click()
    page.locator('[data-testid="reboot-overview-view"]').wait_for(state="visible", timeout=5000)
    page.locator('[data-testid="overview-pacing-filters"]').wait_for(state="visible", timeout=5000)
    page.locator('[data-testid^="client-row-"]').first.wait_for(state="visible", timeout=5000)

    # Click client row -> unified Client Profile (COO/CRO/Needs-Me/Blocked, Have/Missing, Ads/Keywords, GA4/Clarity, Audit Chat)
    page.locator('[data-testid^="client-row-"]').first.click()
    page.locator('[data-testid="reboot-client-profile"]').wait_for(state="visible", timeout=5000)
    page.locator('[data-testid="client-ops-lanes"]').wait_for(state="visible", timeout=5000)
    page.locator('[data-testid="client-have-missing-grid"]').wait_for(state="visible", timeout=5000)
    page.locator('[data-testid="profile-tab-ads"]').click()
    page.locator('[data-testid="client-ads-detail"]').wait_for(state="visible", timeout=5000)
    page.locator('[data-testid="profile-tab-analytics"]').click()
    page.locator('[data-testid="client-analytics-cards"]').wait_for(state="visible", timeout=5000)
    page.locator('[data-testid="client-chat-input"]').fill("Did you set up the Zoom?")
    page.locator('[data-testid="client-chat-send"]').click()
    page.locator('[data-testid="chat-msg-assistant"]').first.wait_for(state="visible", timeout=5000)

    # Google Ads SOP: checkpoint strip + work-by-phase + scorecard + run read-only -> approve -> phase_1_intake unlocked
    page.locator('[data-testid="reboot-nav-ads_sop"]').click()
    page.locator('[data-testid="reboot-sop-ads"]').wait_for(state="visible", timeout=5000)
    page.locator('[data-testid="checkpoint-strip"]').wait_for(state="visible", timeout=5000)
    for cp in ("day_0", "day_14", "day_30", "day_60", "day_90"):
        page.locator(f'[data-testid="checkpoint-card-{cp}"]').wait_for(state="visible", timeout=5000)
    page.locator('[data-testid="capture-cp-day_14"]').click()
    page.locator('[data-testid="checkpoint-card-day_14"]').get_by_text("Captured · 8 of 8 measures").wait_for(state="visible", timeout=5000)
    page.locator('[data-testid="work-by-phase-table"]').wait_for(state="visible", timeout=5000)
    page.locator('[data-testid="scorecard-table"]').wait_for(state="visible", timeout=5000)
    page.locator('[data-testid="sop-run-trigger_gate"]').click()
    page.locator('[data-testid="sop-approve-trigger_gate"]').wait_for(state="visible", timeout=5000)
    page.locator('[data-testid="sop-approve-trigger_gate"]').click()
    page.locator('[data-testid="sop-run-phase_1_intake"]').wait_for(state="visible", timeout=5000)

    # SEO/GEO SOP
    page.locator('[data-testid="reboot-nav-seo_sop"]').click()
    page.locator('[data-testid="reboot-sop-seo"]').wait_for(state="visible", timeout=5000)
    page.locator('[data-testid="sop-stage-stage_0_access"]').wait_for(state="visible", timeout=5000)

    # COO Desk & CRO Desk (Fulfillment matrix + Client conversion + Monte Carlo card)
    page.locator('[data-testid="reboot-nav-coo"]').click()
    page.locator('[data-testid="reboot-coo-view"]').wait_for(state="visible", timeout=5000)
    page.locator('[data-testid="coo-delivery-matrix"]').wait_for(state="visible", timeout=5000)
    page.locator('[data-testid="reboot-nav-cro"]').click()
    page.locator('[data-testid="cro-monte-carlo-card"]').wait_for(state="visible", timeout=5000)
    page.locator('[data-testid="cro-client-conversion"]').wait_for(state="visible", timeout=5000)
    page.locator('[data-testid="cro-intel-watch"]').wait_for(state="visible", timeout=5000)

    # Intel & Research view
    page.locator('[data-testid="reboot-nav-intel"]').click()
    page.locator('[data-testid="reboot-intel-view"]').wait_for(state="visible", timeout=5000)
    page.locator('[data-testid="intel-google-watch"]').wait_for(state="visible", timeout=5000)
    page.locator('[data-testid="intel-lessons-grid"]').wait_for(state="visible", timeout=5000)
    page.locator('[data-testid="intel-notification-rules"]').wait_for(state="visible", timeout=5000)

    # Approvals & Runs + stale hash guard via API (from Python so Chromium does not log 409 console.error)
    page.locator('[data-testid="reboot-nav-approvals"]').click()
    page.locator('[data-testid="reboot-approvals-view"]').wait_for(state="visible", timeout=5000)
    req = urllib.request.Request(
        f"{base_url}/api/reboot/approvals/apr-demo-1/decide",
        data=json.dumps({"action_hash": "stale-hash-xyz", "verdict": "approve"}).encode("utf-8"),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    stale_status = 0
    try:
        with urllib.request.urlopen(req, timeout=5) as resp:
            stale_status = resp.status
    except urllib.error.HTTPError as err:
        stale_status = err.code
    if stale_status != 409:
        raise AssertionError(f"Expected 409 stale rejection, got {stale_status}")

    # Switch back to SignalProof and verify MAI/CD workspace still intact
    page.locator('[data-testid="ws-signalproof"]').click()
    page.locator('[data-testid="nav-all"]').wait_for(state="visible", timeout=5000)


def run_suite(base_url: str) -> dict[str, Any]:
    errors: list[str] = []
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        context = browser.new_context(viewport={"width": 1440, "height": 900})
        page = context.new_page()
        attach_error_listeners(page, errors)
        page.goto(base_url, wait_until="domcontentloaded")
        wait_for_app_ready(page)

        filter_ms = assert_instant_filter_latency(page)
        assert_kanban_drag_and_drop(page)
        assert_milestone_auto_default(page)
        assert_keyboard_shortcuts(page)
        sse_ms = assert_mcp_live_push(page, base_url)
        assert_triage_and_command_center(page)
        assert_reboot_ops_workspace(page, base_url)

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
