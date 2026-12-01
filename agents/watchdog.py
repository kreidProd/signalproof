"""5-minute self-healing watchdog for SignalProof sidecar, proxy pool, and bounce breaker."""

from __future__ import annotations

import argparse
import os
import re
import subprocess
import time
from dataclasses import dataclass, field
from typing import Any, Callable

import httpx

MAX_RAM_MB = 3200.0
BOUNCE_RATE_LIMIT = 0.025
DEFAULT_POLL_INTERVAL_SECONDS = 300

_MEM_RE = re.compile(r"^\s*([0-9]+(?:\.[0-9]+)?)\s*([KMG]i?B|B)", re.IGNORECASE)
_UNIT_TO_MB = {
    "b": 1.0 / (1024.0 * 1024.0),
    "kb": 1.0 / 1000.0,
    "kib": 1.0 / 1024.0,
    "mb": 1.0,
    "mib": 1.0,
    "gb": 1000.0,
    "gib": 1024.0,
}

CommandRunner = Callable[[list[str]], tuple[int, str]]


def _default_sidecar_health_url() -> str:
    base = os.environ.get("SIDECAR_URL", "http://127.0.0.1:18001").rstrip("/")
    return f"{base}/healthz"


@dataclass
class WatchdogConfig:
    """Configuration for the SignalProof 5-minute watchdog."""

    sidecar_health_url: str = field(default_factory=_default_sidecar_health_url)
    control_plane_url: str = "http://127.0.0.1:18080"
    container_name: str = "sidecar"
    max_ram_mb: float = MAX_RAM_MB
    bounce_rate_limit: float = BOUNCE_RATE_LIMIT
    ca_proxy_pool: list[str] = field(default_factory=list)
    commanddesk_mcp_url: str = ""
    linear_api_url: str = "https://api.linear.app/graphql"
    linear_api_key: str = ""
    linear_team_id: str = ""
    dry_run: bool = False


@dataclass
class WatchdogState:
    """Mutable state tracked across watchdog cycles."""

    proxy_index: int = 0
    bounce_breaker_tripped: bool = False
    last_restart_reason: str | None = None
    escalations: list[dict[str, Any]] = field(default_factory=list)


def default_command_runner(cmd: list[str]) -> tuple[int, str]:
    """Execute a shell command and return (exit_code, combined_output)."""
    proc = subprocess.run(cmd, capture_output=True, text=True, check=False)
    output = (proc.stdout or proc.stderr or "").strip()
    return proc.returncode, output


def parse_mem_usage_mb(raw: str) -> float:
    """Parse docker stats MemUsage string (e.g. '1234MiB / 4GiB') into MB."""
    used_part = raw.split("/")[0].strip()
    match = _MEM_RE.match(used_part)
    if not match:
        raise ValueError(f"Unrecognized memory usage format: {raw!r}")
    value = float(match.group(1))
    unit = match.group(2).lower()
    return round(value * _UNIT_TO_MB[unit], 2)


def check_sidecar_health(client: httpx.Client, url: str) -> tuple[bool, str]:
    """Check sidecar /healthz endpoint and return (healthy, detail)."""
    try:
        resp = client.get(url, timeout=5.0)
        if resp.status_code == 200:
            return True, "ok"
        return False, f"http_{resp.status_code}"
    except Exception as exc:
        return False, f"error:{exc}"


def get_container_ram_mb(runner: CommandRunner, container_name: str) -> float:
    """Query container RAM usage in MB via docker stats."""
    code, out = runner(
        ["docker", "stats", "--no-stream", "--format", "{{.MemUsage}}", container_name]
    )
    if code != 0:
        raise RuntimeError(f"docker stats failed ({code}): {out}")
    return parse_mem_usage_mb(out)


def restart_sidecar(runner: CommandRunner, container_name: str, dry_run: bool) -> bool:
    """Restart the sidecar container unless dry_run is enabled."""
    if dry_run:
        return True
    code, out = runner(["docker", "restart", container_name])
    if code != 0:
        raise RuntimeError(f"docker restart failed ({code}): {out}")
    return True


def rotate_ca_proxy(pool: list[str], current_index: int) -> tuple[str | None, int]:
    """Select the next CA proxy URL from CA_PROXY_POOL."""
    if not pool:
        return None, 0
    next_index = (current_index + 1) % len(pool)
    return pool[next_index], next_index


def should_trip_bounce_breaker(bounce_rate: float, limit: float = BOUNCE_RATE_LIMIT) -> bool:
    """Return True strictly when bounce_rate exceeds limit (default 2.5% / 0.025)."""
    return bounce_rate > limit


def _build_linear_payload(team_id: str, title: str, details: str) -> dict[str, Any]:
    """Build a Linear GraphQL issueCreate mutation payload."""
    query = (
        "mutation IssueCreate($input: IssueCreateInput!) {"
        " issueCreate(input: $input) { success issue { id identifier url } } }"
    )
    return {
        "query": query,
        "variables": {"input": {"teamId": team_id, "title": title, "description": details}},
    }


def escalate_incident(
    client: httpx.Client,
    config: WatchdogConfig,
    title: str,
    details: str,
) -> dict[str, Any]:
    """Escalate an unrecovered incident to CommandDesk MCP or Linear GraphQL API."""
    if config.commanddesk_mcp_url:
        payload = {"tool": "create_incident", "title": title, "details": details}
        if config.dry_run:
            return {"target": "commanddesk_mcp", "sent": False, "dry_run": True, "payload": payload}
        resp = client.post(config.commanddesk_mcp_url, json=payload, timeout=10.0)
        resp.raise_for_status()
        return {"target": "commanddesk_mcp", "sent": True, "status_code": resp.status_code}

    if config.linear_api_key and config.linear_team_id:
        payload = _build_linear_payload(config.linear_team_id, title, details)
        if config.dry_run:
            return {"target": "linear", "sent": False, "dry_run": True, "payload": payload}
        headers = {"Authorization": config.linear_api_key}
        resp = client.post(config.linear_api_url, json=payload, headers=headers, timeout=10.0)
        resp.raise_for_status()
        return {"target": "linear", "sent": True, "status_code": resp.status_code}

    return {"target": "log_only", "sent": False, "title": title, "details": details}


def _evaluate_sidecar(
    client: httpx.Client,
    runner: CommandRunner,
    config: WatchdogConfig,
) -> tuple[bool, float, str | None]:
    """Return (needs_restart, ram_mb, reason)."""
    healthy, health_detail = check_sidecar_health(client, config.sidecar_health_url)
    ram_mb = 0.0
    try:
        ram_mb = get_container_ram_mb(runner, config.container_name)
    except RuntimeError as exc:
        return True, ram_mb, f"ram_probe_failed:{exc}"

    if not healthy:
        return True, ram_mb, f"unhealthy:{health_detail}"
    if ram_mb > config.max_ram_mb:
        return True, ram_mb, f"ram_exceeded:{ram_mb}MB>{config.max_ram_mb}MB"
    return False, ram_mb, None


def run_watchdog_cycle(
    config: WatchdogConfig,
    state: WatchdogState,
    *,
    client: httpx.Client | None = None,
    runner: CommandRunner | None = None,
    bounce_rate: float = 0.0,
    proxy_blocked: bool = False,
) -> dict[str, Any]:
    """Run one self-healing watchdog cycle."""
    http = client or httpx.Client(timeout=10.0)
    cmd_runner = runner or default_command_runner
    try:
        needs_restart, ram_mb, reason = _evaluate_sidecar(http, cmd_runner, config)
        restarted = False
        if needs_restart and reason:
            restarted = restart_sidecar(cmd_runner, config.container_name, config.dry_run)
            state.last_restart_reason = reason
            state.escalations.append(
                escalate_incident(http, config, "Sidecar self-heal triggered", reason)
            )

        rotated_proxy = None
        if proxy_blocked:
            rotated_proxy, state.proxy_index = rotate_ca_proxy(
                config.ca_proxy_pool, state.proxy_index
            )

        tripped = should_trip_bounce_breaker(bounce_rate, config.bounce_rate_limit)
        if tripped:
            state.bounce_breaker_tripped = True
            state.escalations.append(
                escalate_incident(
                    http,
                    config,
                    "Outbound bounce circuit-breaker tripped",
                    f"Observed bounce rate {bounce_rate:.4f} > {config.bounce_rate_limit:.4f}",
                )
            )

        return {
            "ram_mb": ram_mb,
            "restarted": restarted,
            "restart_reason": reason,
            "rotated_proxy": rotated_proxy,
            "bounce_breaker_tripped": state.bounce_breaker_tripped,
            "escalations": len(state.escalations),
            "dry_run": config.dry_run,
        }
    finally:
        if client is None:
            http.close()


def config_from_env(dry_run: bool = False) -> WatchdogConfig:
    """Build WatchdogConfig from environment variables."""
    pool_raw = os.getenv("CA_PROXY_POOL", "")
    pool = [item.strip() for item in pool_raw.split(",") if item.strip()]
    sidecar_url = os.getenv("SIDECAR_URL", "http://127.0.0.1:18001").rstrip("/")
    health_url = os.getenv("SIDECAR_HEALTH_URL") or f"{sidecar_url}/healthz"
    cp_url = os.getenv("CONTROL_PLANE_URL") or os.getenv("PUBLIC_BASE_URL") or "http://127.0.0.1:18080"
    max_ram = os.getenv("SIDECAR_MAX_RAM_MB") or os.getenv("MAX_RAM_MB") or str(MAX_RAM_MB)
    bounce = (
        os.getenv("BOUNCE_RATE_THRESHOLD")
        or os.getenv("BOUNCE_RATE_LIMIT")
        or str(BOUNCE_RATE_LIMIT)
    )
    return WatchdogConfig(
        sidecar_health_url=health_url,
        control_plane_url=cp_url,
        container_name=os.getenv("SIDECAR_CONTAINER", "sidecar"),
        max_ram_mb=float(max_ram),
        bounce_rate_limit=float(bounce),
        ca_proxy_pool=pool,
        commanddesk_mcp_url=os.getenv("COMMANDDESK_MCP_URL", ""),
        linear_api_key=os.getenv("LINEAR_API_KEY", ""),
        linear_team_id=os.getenv("LINEAR_TEAM_ID", ""),
        dry_run=dry_run,
    )


def main(argv: list[str] | None = None) -> int:
    """CLI entrypoint for the 5-minute SignalProof watchdog."""
    parser = argparse.ArgumentParser(description="SignalProof 5-minute watchdog")
    parser.add_argument("--dry-run", action="store_true", help="Do not execute restarts/HTTP")
    parser.add_argument("--once", action="store_true", help="Run a single cycle and exit")
    parser.add_argument("--interval", type=int, default=DEFAULT_POLL_INTERVAL_SECONDS)
    args = parser.parse_args(argv)

    config = config_from_env(dry_run=args.dry_run)
    state = WatchdogState()
    while True:
        run_watchdog_cycle(config, state)
        if args.once:
            return 0
        time.sleep(args.interval)


if __name__ == "__main__":
    raise SystemExit(main())
