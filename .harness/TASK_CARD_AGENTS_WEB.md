# TASK CARD — Autonomous Agents, Scripts & Cloudflare Pages UI (`agents/`, `scripts/`, `web-ops/`)

- **Allowed files:** `agents/**`, `scripts/**`, `web-ops/**` (do NOT touch `sidecar/`, `crates/`, `migrations/`, or root configs).
- **Read-only references:** `.harness/SPEC.md`, `pyproject.toml`, `migrations/0001_init.sql`.
- **Deliverables:**
  1. `agents/`: `__init__.py`, `common.py` (observed-copy validator), `watchdog.py` (5-min RAM/health check, sidecar restart, `CA_PROXY_POOL` rotation, `>2.5%` bounce circuit-breaker, CommandDesk MCP / Linear escalator), `harvester.py`, `treg_enricher.py` (Grade-A-only credit guard), `sequencer_sync.py`, `reinvest_tracker.py`, and `agents/tests/`.
  2. `scripts/setup_stripe_skus.py` (`--dry-run` + mockable HTTP), `scripts/deploy_hetzner.sh` (`--dry-run`, `bash -n` clean).
  3. `web-ops/`: React + Vite + TypeScript + Tailwind SPA with `/ops` Founder Command Center and `/portal` `$499/mo` 15-Site Agency Portal, `public/_redirects`, `eslint.config.js` (`complexity: ["error", 10]`), Vitest tests, and `npm run build`.
- **Verify commands:**
  - `.venv/bin/ruff check agents scripts`
  - `PATH="$PWD/.venv/bin:$PATH" pytest agents/tests/`
  - `cd web-ops && npm run lint && npx tsc --noEmit && npm test -- --run --passWithNoTests && npm run build`
- **Constraints:** Complexity `<= 10` per function in Python (`ruff C901`) and TypeScript (`eslint complexity`). Observed-behavior-only copy everywhere.
