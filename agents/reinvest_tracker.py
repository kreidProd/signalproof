"""Cash-reinvestment tracker and deterministic auto-scaling tier resolver."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

PRICES_USD = {
    "setup_497": 497.0,
    "monitor_249": 249.0,
    "agency_499": 499.0,
}


@dataclass(frozen=True)
class ScalingTier:
    """Deterministic infrastructure scaling tier unlocked by net cash collected."""

    tier_id: int
    name: str
    min_net_cash_usd: float
    hetzner_nodes: str
    sidecar_concurrency: int
    treg_daily_cap: int


SCALING_TIERS: tuple[ScalingTier, ...] = (
    ScalingTier(0, "bootstrap", 0.0, "1x 4GB Hetzner", 4, 25),
    ScalingTier(1, "traction", 1500.0, "2x 4GB Hetzner", 8, 75),
    ScalingTier(2, "growth", 5000.0, "4x 8GB Hetzner", 16, 200),
    ScalingTier(3, "scale", 15000.0, "Dedicated Cluster", 32, 500),
)


def compute_net_cash(
    setup_count: int,
    monitor_count: int,
    agency_count: int,
    infra_cost_usd: float,
    api_cost_usd: float,
) -> dict[str, float]:
    """Compute gross revenue, costs, MRR, and net cash collected."""
    setup_rev = setup_count * PRICES_USD["setup_497"]
    monitor_rev = monitor_count * PRICES_USD["monitor_249"]
    agency_rev = agency_count * PRICES_USD["agency_499"]
    gross_cash = round(setup_rev + monitor_rev + agency_rev, 2)
    mrr_usd = round(monitor_rev + agency_rev, 2)
    total_costs = round(infra_cost_usd + api_cost_usd, 2)
    net_cash = round(gross_cash - total_costs, 2)
    return {
        "gross_cash_usd": gross_cash,
        "mrr_usd": mrr_usd,
        "total_costs_usd": total_costs,
        "net_cash_usd": net_cash,
    }


def resolve_scaling_tier(net_cash_usd: float) -> dict[str, Any]:
    """Resolve the current scaling tier and progress toward the next tier."""
    current = SCALING_TIERS[0]
    next_tier: ScalingTier | None = None

    for idx, tier in enumerate(SCALING_TIERS):
        if net_cash_usd >= tier.min_net_cash_usd:
            current = tier
            next_tier = SCALING_TIERS[idx + 1] if idx + 1 < len(SCALING_TIERS) else None

    if next_tier is None:
        progress_pct = 100.0
    else:
        span = next_tier.min_net_cash_usd - current.min_net_cash_usd
        gained = max(0.0, net_cash_usd - current.min_net_cash_usd)
        progress_pct = round(min(100.0, (gained / span) * 100.0), 2)

    return {
        "current_tier": current,
        "next_tier": next_tier,
        "progress_pct": progress_pct,
    }
