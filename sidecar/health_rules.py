"""Health-data vertical toggle evaluator (FTC Act Section 5 & State Health-Data Privacy)."""

from __future__ import annotations

import json
from functools import lru_cache
from pathlib import Path
from typing import Any

from sidecar.guardrails import validate_observed_copy
from sidecar.trackers import classify_tracker

RULES_PATH = Path(__file__).resolve().parent / "rules" / "health_data.json"


@lru_cache(maxsize=1)
def load_health_rules() -> dict[str, Any]:
    """Load and validate health_data.json ruleset."""
    data = json.loads(RULES_PATH.read_text(encoding="utf-8"))
    for rule in data.get("rules", []):
        validate_observed_copy(rule.get("title", ""))
        validate_observed_copy(rule.get("description", ""))
        validate_observed_copy(rule.get("framework", ""))
    return data


def _matching_patterns(text: str, patterns: list[str]) -> list[str]:
    lower = text.lower()
    return [p for p in patterns if p.lower() in lower]


def evaluate_health_rules(
    page_url: str,
    captured_requests: list[dict[str, str]],
    enabled: bool,
) -> list[dict[str, Any]]:
    """Evaluate captured third-party requests against health-context URL/param patterns."""
    if not enabled:
        return []

    rules_data = load_health_rules()
    patterns: list[str] = rules_data["health_context_patterns"]
    target_categories = set(rules_data["target_tracker_categories"])
    rule_meta = rules_data["rules"][0]

    page_matches = _matching_patterns(page_url, patterns)
    findings: list[dict[str, Any]] = []

    for req in captured_requests:
        req_url = req.get("url", "")
        referer = req.get("referer", "")
        hit = classify_tracker(req_url)
        if hit is None or hit["category"] not in target_categories:
            continue

        matched = sorted(
            set(
                page_matches
                + _matching_patterns(req_url, patterns)
                + _matching_patterns(referer, patterns)
            )
        )
        if not matched:
            continue

        summary = (
            f"Observed {hit['vendor']} ({hit['category']}) request transmitting "
            f"health-context indicator(s) {', '.join(matched)}."
        )
        validate_observed_copy(summary)
        findings.append(
            {
                "rule_id": rule_meta["rule_id"],
                "framework": rule_meta["framework"],
                "vendor": hit["vendor"],
                "category": hit["category"],
                "matched_patterns": matched,
                "request_url": req_url,
                "summary": summary,
            }
        )

    return findings
