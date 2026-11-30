# TASK CARD — Python 3.12 Playwright Sidecar (`sidecar/`)

- **Allowed files:** `sidecar/**` (do NOT touch `crates/`, `agents/`, `scripts/`, `web-ops/`, `migrations/`, or root configs).
- **Read-only references:** `.harness/SPEC.md`, `pyproject.toml`.
- **Deliverables:**
  1. `sidecar/Dockerfile` (`mcr.microsoft.com/playwright/python:v1.50.0-noble`, non-root, port `8001`).
  2. `sidecar/__init__.py`, `sidecar/guardrails.py`, `sidecar/fingerprinter.py`, `sidecar/trackers.py` (65+ tracker signatures), `sidecar/rules/health_data.json`, `sidecar/health_rules.py`, `sidecar/pci_collector.py`, `sidecar/scorer.py`, `sidecar/scanner.py`, `sidecar/pdf_renderer.py`, `sidecar/app.py`.
  3. `sidecar/tests/` with local HTTP fixture server testing WooCommerce+OneTrust Grade A, Shopify locked checkout Clean, health-data FTC/state toggle, timeout/semaphore cleanup (`context.close()`), and all 3 PDF templates (`fix_pack`, `proof_of_fix`, `audit_log`).
- **Verify commands:**
  - `.venv/bin/ruff check sidecar`
  - `PATH="$PWD/.venv/bin:$PATH" pytest sidecar/tests/`
- **Constraints:** Every function McCabe complexity `<= 10` (`ruff C901`). `asyncio.Semaphore(4)`, 45s hard timeout, `try ... finally: await context.close()`.
