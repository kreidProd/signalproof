"""Non-negotiable copy and PCI scope guardrails for SignalProof."""

from __future__ import annotations

import re

FORBIDDEN_TERMS = re.compile(
    r"\b(illegal|violations?|unlawful|non-compliant|breach\s+of\s+law|hipaa\s+violations?)\b",
    re.IGNORECASE,
)

LOCKED_CHECKOUT_PLATFORMS = frozenset({"shopify"})
MERCHANT_MANAGED_PLATFORMS = frozenset({"woocommerce", "magento", "bigcommerce", "custom"})


def contains_forbidden_terms(text: str) -> list[str]:
    """Return all forbidden guardrail terms found in text."""
    return [m.group(0) for m in FORBIDDEN_TERMS.finditer(text)]


def validate_observed_copy(text: str) -> str:
    """Validate that text contains only observed technical behavior and no forbidden terms."""
    matches = contains_forbidden_terms(text)
    if matches:
        raise ValueError(f"Copy contains forbidden term(s): {', '.join(matches)}")
    return text


def pci_scope_for_platform(platform: str) -> bool:
    """Return True if checkout PCI script scope is merchant-managed, False for locked Shopify."""
    normalized = platform.strip().lower()
    if normalized in LOCKED_CHECKOUT_PLATFORMS:
        return False
    return True
