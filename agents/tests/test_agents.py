"""Comprehensive pytest suite for SignalProof agents and scripts."""

from __future__ import annotations

import subprocess
from pathlib import Path

import httpx
import pytest

from agents.common import assert_observed_copy, report_agent_heartbeat, validate_observed_copy
from agents.harvester import classify_vertical, harvest_and_enqueue, normalize_domain
from agents.reinvest_tracker import compute_net_cash, resolve_scaling_tier
from agents.sequencer_sync import build_merge_fields, sync_leads
from agents.treg_enricher import enrich_batch, is_enrichable_grade
from agents.watchdog import (
    WatchdogConfig,
    WatchdogState,
    config_from_env,
    escalate_incident,
    parse_mem_usage_mb,
    restart_sidecar,
    rotate_ca_proxy,
    run_watchdog_cycle,
    should_trip_bounce_breaker,
)
from scripts.setup_stripe_skus import setup_skus


def _mock_client(handler) -> httpx.Client:
    return httpx.Client(transport=httpx.MockTransport(handler))


def test_observed_copy_validator_blocks_forbidden_terms() -> None:
    assert validate_observed_copy("Observed 3 trackers firing before consent.") == []
    bad = "This site has HIPAA violations and illegal non-compliant tracking."
    matches = validate_observed_copy(bad)
    assert len(matches) >= 3
    with pytest.raises(ValueError, match="Forbidden term"):
        assert_observed_copy("Unlawful breach of law detected")


def test_watchdog_dry_run_ram_restart_and_healthy_no_restart() -> None:
    calls: list[list[str]] = []

    def runner_over_ram(cmd: list[str]) -> tuple[int, str]:
        calls.append(cmd)
        return 0, "3250MiB / 4096MiB"

    client = _mock_client(lambda req: httpx.Response(200, json={"status": "ok"}))
    cfg = WatchdogConfig(
        ca_proxy_pool=["http://ca1:8080", "http://ca2:8080"],
        commanddesk_mcp_url="http://localhost:9000/mcp",
        dry_run=True,
    )
    state = WatchdogState()
    result = run_watchdog_cycle(cfg, state, client=client, runner=runner_over_ram)
    assert result["restarted"] is True
    assert "ram_exceeded" in str(result["restart_reason"])
    assert result["dry_run"] is True
    assert len(state.escalations) == 1
    assert state.escalations[0]["target"] == "commanddesk_mcp"

    def runner_ok_ram(cmd: list[str]) -> tuple[int, str]:
        return 0, "1800MiB / 4096MiB"

    state2 = WatchdogState()
    result_ok = run_watchdog_cycle(cfg, state2, client=client, runner=runner_ok_ram)
    assert result_ok["restarted"] is False
    assert parse_mem_usage_mb("2.0GiB / 4GiB") == 2048.0


def test_watchdog_healthz_failure_triggers_restart() -> None:
    restarted_cmds: list[list[str]] = []

    def runner(cmd: list[str]) -> tuple[int, str]:
        if cmd[:2] == ["docker", "stats"]:
            return 0, "1200MiB / 4096MiB"
        restarted_cmds.append(cmd)
        return 0, "sidecar"

    client = _mock_client(lambda req: httpx.Response(503))
    cfg = WatchdogConfig(dry_run=False)
    state = WatchdogState()
    result = run_watchdog_cycle(cfg, state, client=client, runner=runner)
    assert result["restarted"] is True
    assert result["restart_reason"] == "unhealthy:http_503"
    assert restarted_cmds == [["docker", "restart", "sidecar"]]


def test_watchdog_proxy_rotation_and_bounce_breaker_boundary() -> None:
    pool = ["http://ca1:8080", "http://ca2:8080", "http://ca3:8080"]
    p1, idx1 = rotate_ca_proxy(pool, 0)
    p2, idx2 = rotate_ca_proxy(pool, idx1)
    p3, idx3 = rotate_ca_proxy(pool, idx2)
    assert (p1, idx1) == ("http://ca2:8080", 1)
    assert (p2, idx2) == ("http://ca3:8080", 2)
    assert (p3, idx3) == ("http://ca1:8080", 0)

    assert should_trip_bounce_breaker(0.025) is False
    assert should_trip_bounce_breaker(0.0251) is True


def test_watchdog_escalate_linear_and_commanddesk() -> None:
    seen_urls: list[str] = []

    def handler(req: httpx.Request) -> httpx.Response:
        seen_urls.append(str(req.url))
        return httpx.Response(200, json={"data": {"issueCreate": {"success": True}}})

    client = _mock_client(handler)
    cfg_linear = WatchdogConfig(
        linear_api_key="lin_test",
        linear_team_id="TEAM-1",
        dry_run=False,
    )
    res = escalate_incident(client, cfg_linear, "Test incident", "Details")
    assert res["target"] == "linear"
    assert res["sent"] is True
    assert seen_urls == ["https://api.linear.app/graphql"]


def test_harvester_normalizes_dedups_and_enqueues() -> None:
    assert normalize_domain("https://www.ExampleShop.com/cart") == "exampleshop.com"
    assert classify_vertical("vitalhealthclinic.com") == "health_wellness"
    assert classify_vertical("coolgadgets.io") == "ecommerce"

    posted: list[str] = []

    def handler(req: httpx.Request) -> httpx.Response:
        posted.append(req.content.decode())
        return httpx.Response(201, json={"queued": True})

    client = _mock_client(handler)
    res = harvest_and_enqueue(
        ["https://www.coolgadgets.io", "coolgadgets.io/sale", "vitalhealthclinic.com"],
        "http://localhost:8080",
        client=client,
    )
    assert len(res) == 2
    assert len(posted) == 2


def test_treg_enricher_strict_grade_a_only() -> None:
    assert is_enrichable_grade("A") is True
    assert is_enrichable_grade("B") is False
    assert is_enrichable_grade("Clean") is False

    api_calls: list[str] = []

    def handler(req: httpx.Request) -> httpx.Response:
        api_calls.append(req.content.decode())
        return httpx.Response(
            200,
            json={"email": "founder@gradea.com", "name": "Alex", "title": "VP Growth"},
        )

    client = _mock_client(handler)
    targets = [
        {"domain": "gradea.com", "grade": "A"},
        {"domain": "gradeb.com", "grade": "B"},
        {"domain": "clean.com", "grade": "Clean"},
    ]
    out = enrich_batch(targets, "treg_key", client=client)
    assert out["enriched"] == 1
    assert out["skipped"] == 2
    assert len(api_calls) == 1


def test_sequencer_sync_copy_guardrails_and_bounce_halt() -> None:
    leads = [
        {
            "domain": "good.com",
            "grade": "A",
            "enrichment_status": "enriched",
            "contact_email": "cto@good.com",
            "observed_summary": "3 ad pixels fired before opt-in on /cart",
            "platform": "woocommerce",
            "pre_consent_tracker_count": 3,
            "post_optout_tracker_count": 1,
        },
        {
            "domain": "badcopy.com",
            "grade": "A",
            "enrichment_status": "enriched",
            "contact_email": "cto@badcopy.com",
            "observed_summary": "Illegal HIPAA violations on checkout",
            "platform": "shopify",
        },
    ]
    halted = sync_leads(leads, "https://seq.example/leads", "k", bounce_rate=0.0251)
    assert halted["halted"] is True
    assert halted["synced"] == 0

    fields = build_merge_fields(leads[0])
    assert fields["pre_consent_tracker_count"] == 3

    res = sync_leads(leads, "https://seq.example/leads", "k", bounce_rate=0.025, dry_run=True)
    assert res["halted"] is False
    assert res["synced"] == 1
    assert len(res["rejected"]) == 1


def test_reinvest_tracker_and_tier_transitions() -> None:
    fin = compute_net_cash(
        setup_count=4,
        monitor_count=2,
        agency_count=1,
        infra_cost_usd=100.0,
        api_cost_usd=50.0,
    )
    # 4*497 + 2*249 + 1*499 = 1988 + 498 + 499 = 2985; minus 150 = 2835
    assert fin["gross_cash_usd"] == 2985.0
    assert fin["mrr_usd"] == 997.0
    assert fin["net_cash_usd"] == 2835.0

    t0 = resolve_scaling_tier(0.0)
    t1 = resolve_scaling_tier(1500.0)
    t2 = resolve_scaling_tier(5000.0)
    t3 = resolve_scaling_tier(15000.0)
    assert t0["current_tier"].name == "bootstrap"
    assert t1["current_tier"].name == "traction"
    assert t2["current_tier"].name == "growth"
    assert t3["current_tier"].name == "scale"
    assert t3["progress_pct"] == 100.0


def test_scripts_dry_run_and_stripe_mock() -> None:
    dry = setup_skus("", dry_run=True)
    assert len(dry) == 3
    assert {row["unit_amount_cents"] for row in dry} == {49700, 24900, 49900}

    def stripe_handler(req: httpx.Request) -> httpx.Response:
        if req.method == "GET":
            return httpx.Response(200, json={"data": []})
        if req.url.path.endswith("/products"):
            return httpx.Response(200, json={"id": "prod_123"})
        return httpx.Response(200, json={"id": "price_123"})

    created = setup_skus("sk_test_123", client=_mock_client(stripe_handler))
    assert all(row["status"] == "created" for row in created)

    script_path = Path("scripts/deploy_hetzner.sh")
    syntax = subprocess.run(["bash", "-n", str(script_path)], capture_output=True, text=True)
    assert syntax.returncode == 0
    dry_sh = subprocess.run(
        [str(script_path), "--dry-run"],
        capture_output=True,
        text=True,
        check=False,
    )
    assert dry_sh.returncode == 0


def test_watchdog_live_escalation_env_and_failure_branches(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("SIDECAR_URL", "http://sidecar:8001")
    monkeypatch.setenv("SIDECAR_MAX_RAM_MB", "3000")
    monkeypatch.setenv("BOUNCE_RATE_THRESHOLD", "0.02")
    monkeypatch.setenv("CA_PROXY_POOL", "http://p1:8080, http://p2:8080")
    cfg = config_from_env(dry_run=False)
    assert cfg.sidecar_health_url == "http://sidecar:8001/healthz"
    assert cfg.max_ram_mb == 3000.0
    assert cfg.bounce_rate_limit == 0.02
    assert cfg.ca_proxy_pool == ["http://p1:8080", "http://p2:8080"]

    sent_urls: list[str] = []

    def esc_handler(req: httpx.Request) -> httpx.Response:
        sent_urls.append(str(req.url))
        return httpx.Response(200, json={"ok": True})

    http = _mock_client(esc_handler)
    cmd_res = escalate_incident(
        http,
        WatchdogConfig(commanddesk_mcp_url="http://127.0.0.1:4141/mcp", dry_run=False),
        "Alert",
        "Details",
    )
    assert cmd_res["sent"] is True
    assert cmd_res["target"] == "commanddesk_mcp"

    lin_res = escalate_incident(
        http,
        WatchdogConfig(linear_api_key="lin_123", linear_team_id="MAI", dry_run=False),
        "Alert",
        "Details",
    )
    assert lin_res["sent"] is True
    assert lin_res["target"] == "linear"
    assert len(sent_urls) == 2

    assert restart_sidecar(lambda _c: (0, "ok"), "sidecar", dry_run=False) is True
    with pytest.raises(RuntimeError):
        restart_sidecar(lambda _c: (1, "boom"), "sidecar", dry_run=False)

    # Unhealthy HTTP 500 + docker stats failure branches
    unhealthy_http = _mock_client(lambda _r: httpx.Response(500))
    res_unhealthy = run_watchdog_cycle(
        WatchdogConfig(dry_run=True),
        WatchdogState(),
        client=unhealthy_http,
        runner=lambda _c: (0, "100MiB / 4GiB"),
    )
    assert res_unhealthy["restarted"] is True
    assert res_unhealthy["restart_reason"] == "unhealthy:http_500"

    res_ram_err = run_watchdog_cycle(
        WatchdogConfig(dry_run=True),
        WatchdogState(),
        client=_mock_client(lambda _r: httpx.Response(200)),
        runner=lambda _c: (1, "daemon down"),
    )
    assert res_ram_err["restarted"] is True
    assert "ram_probe_failed" in str(res_ram_err["restart_reason"])


def test_report_agent_heartbeat_best_effort() -> None:
    dry = report_agent_heartbeat(
        "http://localhost:18080",
        "harvester",
        "revenue",
        "running",
        "Harvesting domains",
        progress_pct=50,
        dry_run=True,
    )
    assert dry["posted"] is False
    assert dry["dry_run"] is True

    ok_client = _mock_client(lambda req: httpx.Response(200, json={"ok": True}))
    ok = report_agent_heartbeat(
        "http://localhost:18080",
        "harvester",
        "revenue",
        "running",
        "Harvesting domains",
        current_step="page 2",
        progress_pct=75,
        ops_token="tok",
        client=ok_client,
    )
    assert ok["posted"] is True
    assert ok["status_code"] == 200

    def fail_handler(_req: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("offline")

    offline = report_agent_heartbeat(
        "http://localhost:18080",
        "harvester",
        "revenue",
        "running",
        "Harvesting domains",
        client=_mock_client(fail_handler),
    )
    assert offline["posted"] is False
    assert "offline" in offline["error"]
