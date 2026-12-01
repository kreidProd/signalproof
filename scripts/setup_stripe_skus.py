"""Create or verify SignalProof Stripe products and prices ($497, $249/mo, $499/mo)."""

from __future__ import annotations

import argparse
import os
from dataclasses import dataclass
from typing import Any

import httpx

STRIPE_API_BASE = "https://api.stripe.com/v1"


@dataclass(frozen=True)
class SkuSpec:
    """Stripe product and price definition for a SignalProof tier."""

    plan_tier: str
    product_name: str
    unit_amount_cents: int
    recurring_interval: str | None
    max_domains: int


SKU_SPECS: tuple[SkuSpec, ...] = (
    SkuSpec("single_setup_497", "SignalProof Fix & Setup", 49700, None, 1),
    SkuSpec("single_monitor_249", "SignalProof Single-Site Monitor", 24900, "month", 1),
    SkuSpec("agency_499", "SignalProof Agency 15-Site Portal", 49900, "month", 15),
)


def _find_existing_product(
    client: httpx.Client,
    headers: dict[str, str],
    plan_tier: str,
) -> dict[str, Any] | None:
    """Look up an existing Stripe product by metadata.plan_tier."""
    resp = client.get(
        f"{STRIPE_API_BASE}/products",
        params={"active": "true", "limit": "100"},
        headers=headers,
    )
    resp.raise_for_status()
    for item in resp.json().get("data", []):
        if item.get("metadata", {}).get("plan_tier") == plan_tier:
            return item
    return None


def _create_product(
    client: httpx.Client,
    headers: dict[str, str],
    spec: SkuSpec,
) -> dict[str, Any]:
    """Create a Stripe product for a SignalProof SKU."""
    data = {
        "name": spec.product_name,
        "metadata[plan_tier]": spec.plan_tier,
        "metadata[max_domains]": str(spec.max_domains),
    }
    resp = client.post(f"{STRIPE_API_BASE}/products", data=data, headers=headers)
    resp.raise_for_status()
    return resp.json()


def _create_price(
    client: httpx.Client,
    headers: dict[str, str],
    product_id: str,
    spec: SkuSpec,
) -> dict[str, Any]:
    """Create a Stripe price for a SignalProof product."""
    data: dict[str, str] = {
        "product": product_id,
        "unit_amount": str(spec.unit_amount_cents),
        "currency": "usd",
        "metadata[plan_tier]": spec.plan_tier,
    }
    if spec.recurring_interval:
        data["recurring[interval]"] = spec.recurring_interval
    resp = client.post(f"{STRIPE_API_BASE}/prices", data=data, headers=headers)
    resp.raise_for_status()
    return resp.json()


def setup_skus(
    api_key: str,
    *,
    dry_run: bool = False,
    client: httpx.Client | None = None,
) -> list[dict[str, Any]]:
    """Create or verify all SignalProof Stripe SKUs."""
    if dry_run:
        return [
            {
                "plan_tier": spec.plan_tier,
                "product_name": spec.product_name,
                "unit_amount_cents": spec.unit_amount_cents,
                "recurring_interval": spec.recurring_interval,
                "max_domains": spec.max_domains,
                "status": "dry_run",
            }
            for spec in SKU_SPECS
        ]

    if not api_key:
        raise ValueError("STRIPE_SECRET_KEY is required when not running with --dry-run")

    headers = {"Authorization": f"Bearer {api_key}"}
    http = client or httpx.Client(timeout=15.0)
    results: list[dict[str, Any]] = []
    try:
        for spec in SKU_SPECS:
            existing = _find_existing_product(http, headers, spec.plan_tier)
            if existing:
                results.append(
                    {
                        "plan_tier": spec.plan_tier,
                        "product_id": existing["id"],
                        "status": "verified",
                    }
                )
                continue
            product = _create_product(http, headers, spec)
            price = _create_price(http, headers, product["id"], spec)
            results.append(
                {
                    "plan_tier": spec.plan_tier,
                    "product_id": product["id"],
                    "price_id": price["id"],
                    "status": "created",
                }
            )
        return results
    finally:
        if client is None:
            http.close()


def main(argv: list[str] | None = None) -> int:
    """CLI entrypoint for Stripe SKU provisioning."""
    parser = argparse.ArgumentParser(description="Provision SignalProof Stripe SKUs")
    parser.add_argument("--dry-run", action="store_true", help="Print SKU specs without API calls")
    args = parser.parse_args(argv)

    api_key = os.getenv("STRIPE_SECRET_KEY", "")
    results = setup_skus(api_key, dry_run=args.dry_run)
    for row in results:
        print(f"{row['plan_tier']}: {row['status']}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
