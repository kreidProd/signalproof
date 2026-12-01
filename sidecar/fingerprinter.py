"""Platform and Consent Management Platform (CMP) fingerprinter."""

from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True)
class PlatformRule:
    name: str
    html_markers: tuple[str, ...]
    header_markers: tuple[str, ...]


PLATFORM_RULES: tuple[PlatformRule, ...] = (
    PlatformRule(
        name="shopify",
        html_markers=(
            "cdn.shopify.com",
            "shopify.theme",
            "shopify-payment-button",
            "myshopify.com",
        ),
        header_markers=("x-shopid", "x-shopify-stage"),
    ),
    PlatformRule(
        name="woocommerce",
        html_markers=(
            "wp-content/plugins/woocommerce",
            "woocommerce_params",
            "wc-ajax",
            "woocommerce",
        ),
        header_markers=("x-wc-",),
    ),
    PlatformRule(
        name="magento",
        html_markers=("mage.cookies", "mage/cookies", "x-magento-init", "magento"),
        header_markers=("x-magento-vary", "x-magento-cache-debug"),
    ),
    PlatformRule(
        name="bigcommerce",
        html_markers=("cdn.bigcommerce.com", "bcdata", "bigcommerce"),
        header_markers=("x-bc-store-version", "x-bigcommerce"),
    ),
)


@dataclass(frozen=True)
class CmpSignature:
    vendor: str
    detect_markers: tuple[str, ...]
    reject_selectors: tuple[str, ...]


CMP_SIGNATURES: tuple[CmpSignature, ...] = (
    CmpSignature(
        vendor="OneTrust",
        detect_markers=("onetrust", "optanon", "onetrust-reject-all-handler"),
        reject_selectors=(
            "#onetrust-reject-all-handler",
            ".ot-pc-refuse-all-handler",
            "button.onetrust-close-btn-handler",
        ),
    ),
    CmpSignature(
        vendor="CookieYes",
        detect_markers=("cookieyes", "cky-consent", "cky-btn-reject"),
        reject_selectors=(
            ".cky-btn-reject",
            "button[data-cky-tag='reject-button']",
            ".cky-notice-btn-wrapper .cky-btn-reject",
        ),
    ),
    CmpSignature(
        vendor="TrustArc",
        detect_markers=("trustarc", "truste", "consent.trustarc.com"),
        reject_selectors=(
            ".truste_popframe #reject-all",
            "a.call[id*='reject']",
            ".pdynamicbutton .rejectAll",
            "#truste-consent-required",
        ),
    ),
    CmpSignature(
        vendor="Osano",
        detect_markers=("osano.com", "osano-cm", "osano-cm-deny"),
        reject_selectors=(
            ".osano-cm-deny",
            ".osano-cm-button--type_deny",
            "button.osano-cm-denyAll",
        ),
    ),
    CmpSignature(
        vendor="Usercentrics",
        detect_markers=("usercentrics", "uc-deny-all-button", "usercentrics-root"),
        reject_selectors=(
            "#usercentrics-root >>> button[data-testid='uc-deny-all-button']",
            "#usercentrics-root button[data-testid='uc-deny-all-button']",
            "button[data-testid='uc-deny-all-button']",
            "[data-testid='uc-reject-all-button']",
        ),
    ),
    CmpSignature(
        vendor="Ketch",
        detect_markers=("ketch", "ketch-banner", "swb.ketchcdn.com"),
        reject_selectors=(
            "#ketch-banner button[aria-label*='Reject' i]",
            "button[data-ketch-action='reject']",
            ".ketch-reject-all",
        ),
    ),
)

GENERIC_REJECT_TEXTS: tuple[str, ...] = (
    "Reject All",
    "Decline All",
    "Refuse All",
    "Deny All",
    "Essential Only",
    "Necessary Only",
    "Opt Out",
    "Reject",
    "Decline",
)


def detect_platform(
    html: str,
    headers: dict[str, str] | None = None,
    url: str = "",
) -> str:
    """Detect ecommerce platform from response headers, HTML markers, and URL."""
    lower_html = html.lower()
    lower_url = url.lower()
    header_keys = {k.lower() for k in (headers or {})}

    for rule in PLATFORM_RULES:
        if any(hk.startswith(hm) for hk in header_keys for hm in rule.header_markers):
            return rule.name
        if any(marker in lower_html or marker in lower_url for marker in rule.html_markers):
            return rule.name
    return "custom"


def detect_cmp(html: str) -> str | None:
    """Detect one of the 6 supported CMP vendors from page HTML."""
    lower_html = html.lower()
    for sig in CMP_SIGNATURES:
        if any(marker in lower_html for marker in sig.detect_markers):
            return sig.vendor
    return None


def get_reject_selectors(vendor: str | None) -> list[str]:
    """Return ordered CSS/shadow selectors for a detected CMP vendor (or all known selectors)."""
    if vendor:
        for sig in CMP_SIGNATURES:
            if sig.vendor.lower() == vendor.lower():
                return list(sig.reject_selectors)
    selectors: list[str] = []
    for sig in CMP_SIGNATURES:
        selectors.extend(sig.reject_selectors)
    return selectors
