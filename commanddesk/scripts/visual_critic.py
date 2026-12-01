#!/usr/bin/env python3
"""Playwright + DOM/WCAG + optional Gemini Vision visual critic for CommandDesk."""

from __future__ import annotations

import argparse
import base64
import json
import os
import sys
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any

from playwright.sync_api import Page, sync_playwright

VIEWPORTS = [(1440, 900), (1024, 768)]
SURFACES = [
    "list_view",
    "kanban_board",
    "milestones_timeline",
    "issue_drawer",
    "cmdk_modal",
    "agent_command_center",
    "reboot_overview",
    "reboot_client_profile",
    "reboot_ads_sop",
    "reboot_cro",
    "reboot_overview_dark",
]

DOM_AUDIT_JS = """() => {
  const docOverflow = document.documentElement.scrollWidth > document.documentElement.clientWidth;

  function parseRgb(str) {
    const m = str && str.match(/rgba?\\((\\d+),\\s*(\\d+),\\s*(\\d+)(?:,\\s*([\\d.]+))?\\)/);
    if (!m) return null;
    return { r: +m[1], g: +m[2], b: +m[3], a: m[4] !== undefined ? +m[4] : 1 };
  }

  function luminance(c) {
    const ch = [c.r, c.g, c.b].map(v => {
      const s = v / 255;
      return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
  }

  function contrast(fg, bg) {
    const l1 = luminance(fg);
    const l2 = luminance(bg);
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  }

  function effectiveBg(el) {
    let cur = el;
    while (cur) {
      const bg = parseRgb(getComputedStyle(cur).backgroundColor);
      if (bg && bg.a > 0.1) return bg;
      cur = cur.parentElement;
    }
    return parseRgb(getComputedStyle(document.body).backgroundColor) || { r: 247, g: 247, b: 248, a: 1 };
  }

  let clipping = 0;
  let contrastIssues = 0;
  const nodes = Array.from(document.querySelectorAll('button, a, h1, h2, h3, p, span, td, th')).slice(0, 180);

  for (const el of nodes) {
    const rect = el.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) continue;
    const style = getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden') continue;

    if (el.tagName === 'BUTTON' && el.scrollWidth > el.clientWidth + 4 && style.overflowX === 'hidden' && style.textOverflow !== 'ellipsis') {
      clipping += 1;
    }
    if (el.innerText && el.innerText.trim().length > 0 && el.children.length === 0) {
      const fg = parseRgb(style.color);
      const bg = effectiveBg(el);
      if (fg && bg) {
        const ratio = contrast(fg, bg);
        const fontSize = parseFloat(style.fontSize) || 13;
        const minRatio = fontSize >= 18 ? 3.0 : 4.5;
        if (ratio < minRatio) contrastIssues += 1;
      }
    }
  }

  const bodyBg = getComputedStyle(document.body).backgroundColor;
  const htmlText = document.documentElement.innerHTML;
  const darkTokensPresent = (
    bodyBg === 'rgb(247, 247, 248)' ||
    bodyBg === 'rgb(255, 255, 255)' ||
    bodyBg === 'rgb(8, 9, 10)' ||
    htmlText.includes('#08090A') ||
    htmlText.includes('#F7F7F8')
  );
  const rowEl = document.querySelector('[data-testid^="issue-row"], .issue-row');
  const rowFontPx = rowEl ? parseFloat(getComputedStyle(rowEl).fontSize) : 13;

  return {
    docOverflow,
    clipping,
    contrastIssues,
    darkTokensPresent,
    rowFontPx,
  };
}"""


def open_surface(page: Page, surface: str) -> None:
    page.keyboard.press("Escape")
    page.wait_for_timeout(120)
    if surface == "list_view":
        page.locator('[data-testid="nav-all"]').click()
        page.locator('[data-testid="btn-view-list"]').click()
        page.locator('[data-testid^="issue-row-"]').first.wait_for(state="visible", timeout=5000)
    elif surface == "kanban_board":
        page.locator('[data-testid="nav-all"]').click()
        page.locator('[data-testid="btn-view-board"]').click()
        page.locator('[data-testid="kanban-column-todo"]').wait_for(state="visible", timeout=5000)
    elif surface == "milestones_timeline":
        page.locator('[data-testid="nav-timeline"]').click()
        page.locator('[data-testid="milestones-timeline"]').wait_for(state="visible", timeout=5000)
    elif surface == "issue_drawer":
        page.locator('[data-testid="nav-all"]').click()
        page.locator('[data-testid="btn-view-list"]').click()
        page.locator('[data-testid^="issue-row-"]').first.wait_for(state="visible", timeout=5000)
        page.evaluate("() => document.activeElement?.blur()")
        page.keyboard.press("j")
        page.keyboard.press("Enter")
        page.locator('[data-testid="issue-drawer"]').wait_for(state="visible", timeout=5000)
    elif surface == "cmdk_modal":
        page.locator('[data-testid="nav-all"]').click()
        page.keyboard.press("Meta+k")
        page.locator('[data-testid="command-palette"]').wait_for(state="visible", timeout=5000)
    elif surface == "agent_command_center":
        page.locator('[data-testid="ws-signalproof"]').click()
        page.locator('[data-testid="nav-command-center"]').click()
        page.locator('[data-testid="agent-command-center"]').wait_for(state="visible", timeout=5000)
    elif surface == "reboot_overview":
        page.locator('[data-testid="ws-reboot-ops"]').click()
        page.locator('[data-testid="reboot-nav-overview"]').click()
        page.locator('[data-testid="reboot-overview-view"]').wait_for(state="visible", timeout=5000)
    elif surface == "reboot_client_profile":
        page.locator('[data-testid="ws-reboot-ops"]').click()
        page.locator('[data-testid="reboot-nav-client_profile"]').click()
        page.locator('[data-testid="reboot-client-profile"]').wait_for(state="visible", timeout=5000)
    elif surface == "reboot_ads_sop":
        page.locator('[data-testid="ws-reboot-ops"]').click()
        page.locator('[data-testid="reboot-nav-ads_sop"]').click()
        page.locator('[data-testid="reboot-sop-ads"]').wait_for(state="visible", timeout=5000)
    elif surface == "reboot_cro":
        page.locator('[data-testid="ws-reboot-ops"]').click()
        page.locator('[data-testid="reboot-nav-cro"]').click()
        page.locator('[data-testid="reboot-cro-view"]').wait_for(state="visible", timeout=5000)
    elif surface == "reboot_overview_dark":
        page.locator('[data-testid="ws-reboot-ops"]').click()
        page.locator('[data-testid="reboot-nav-overview"]').click()
        page.locator('[data-testid="reboot-overview-view"]').wait_for(state="visible", timeout=5000)
        page.locator('[data-testid="btn-theme-toggle"]').click()
    page.wait_for_timeout(200)


def score_dom_audit(audit: dict[str, Any]) -> float:
    score = 10.0
    if audit["docOverflow"]:
        score -= 3.5
    score -= min(3.0, audit["clipping"] * 0.5)
    score -= min(2.5, audit["contrastIssues"] * 0.25)
    if not audit["darkTokensPresent"]:
        score -= 1.0
    if abs(audit["rowFontPx"] - 13.0) > 1.5:
        score -= 0.5
    return max(0.0, round(score, 2))


def maybe_gemini_critique(screenshot_paths: list[Path]) -> float | None:
    api_key = os.environ.get("GEMINI_API_KEY", "").strip()
    if not api_key or not screenshot_paths:
        return None
    parts: list[dict[str, Any]] = [
        {
            "text": (
                "Rate these Linear-style dark UI screenshots from 0 to 10 for layout polish, "
                "alignment, contrast, and zero overlap. Reply ONLY with JSON: {\"score\": 9.5}."
            )
        }
    ]
    for path in screenshot_paths[:4]:
        b64 = base64.b64encode(path.read_bytes()).decode("ascii")
        parts.append({"inline_data": {"mime_type": "image/png", "data": b64}})
    url = (
        "https://generativelanguage.googleapis.com/v1beta/models/"
        f"gemini-2.5-flash:generateContent?key={api_key}"
    )
    req = urllib.request.Request(
        url,
        data=json.dumps({"contents": [{"parts": parts}]}).encode("utf-8"),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=20) as resp:
            data = json.loads(resp.read().decode("utf-8"))
        text = data["candidates"][0]["content"]["parts"][0]["text"]
        parsed = json.loads(text.strip().strip("`json").strip("`"))
        return float(parsed["score"])
    except (urllib.error.URLError, KeyError, ValueError, json.JSONDecodeError):
        return None


def run_critic(base_url: str, out_dir: Path) -> dict[str, Any]:
    out_dir.mkdir(parents=True, exist_ok=True)
    details: list[dict[str, Any]] = []
    screenshots: list[Path] = []
    overflow_failures = 0
    clipping_issues = 0
    contrast_issues = 0

    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        for width, height in VIEWPORTS:
            context = browser.new_context(viewport={"width": width, "height": height})
            page = context.new_page()
            page.goto(base_url, wait_until="domcontentloaded")
            page.wait_for_selector('[data-testid="nav-all"]', timeout=15000)
            for surface in SURFACES:
                open_surface(page, surface)
                shot_path = out_dir / f"{surface}_{width}x{height}.png"
                page.screenshot(path=str(shot_path), full_page=False)
                screenshots.append(shot_path)
                audit = page.evaluate(DOM_AUDIT_JS)
                surface_score = score_dom_audit(audit)
                if audit["docOverflow"]:
                    overflow_failures += 1
                clipping_issues += int(audit["clipping"])
                contrast_issues += int(audit["contrastIssues"])
                details.append(
                    {
                        "surface": surface,
                        "viewport": f"{width}x{height}",
                        "score": surface_score,
                        "screenshot": str(shot_path),
                        **audit,
                    }
                )
            context.close()
        browser.close()

    avg_dom = round(sum(d["score"] for d in details) / max(1, len(details)), 2)
    gemini_score = maybe_gemini_critique(screenshots)
    final_score = round(0.7 * avg_dom + 0.3 * gemini_score, 2) if gemini_score is not None else avg_dom

    return {
        "score": final_score,
        "overflow_failures": overflow_failures,
        "clipping_issues": clipping_issues,
        "contrast_issues": contrast_issues,
        "details": details,
    }


def main() -> int:
    parser = argparse.ArgumentParser(description="CommandDesk visual critic")
    parser.add_argument("--url", default="http://127.0.0.1:4141", help="CommandDesk URL")
    parser.add_argument("--out-dir", default="artifacts/visual_critic", help="Screenshot output dir")
    args = parser.parse_args()
    report = run_critic(args.url, Path(args.out_dir))
    print(json.dumps(report, indent=2))
    if report["score"] < 9.0 or report["overflow_failures"] > 0:
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
