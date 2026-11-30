# SignalProof Revenue Engine (P-MAI-5) — Specification

## Architecture
- `crates/control-plane/`: Rust `Axum` + `Tokio` + `SQLx` (`FOR UPDATE SKIP LOCKED`) + `hickory-resolver` + `Askama` SSR (`/r/{token}`) + Stripe Option-A (`$497` setup -> Day-31 `$249/mo` monitor, `$499/mo` 15-site Agency) + HMAC webhooks + `pci_script_inventory.csv` + Supabase S3 SigV4 + Resend mailer + 7-day regression diff cron + monthly/quarterly audit log PDF cron + `/api/ops/*` & `/api/portal/*`. Target RSS `< 50 MB`.
- `sidecar/`: Stateless Python 3.12 + async Playwright Chromium HTTP service (`POST /scan`, `POST /render-pdf`, `GET /healthz`). Hard 45s per-site timeout, guaranteed `context.close()`, capped at 4 concurrent contexts (`<= 3.2 GB` container RAM).
- `web-ops/`: Cloudflare Pages React/Vite/TypeScript/Tailwind SPA (`/ops` Command Center and `/portal` 15-Site Agency Dashboard).
- `agents/` & `scripts/`: Self-healing 5-min watchdog (`watchdog.py`), domain harvester (`harvester.py`), Grade-A-only `treg.to` enricher (`treg_enricher.py`), sequencer sync (`sequencer_sync.py`), cash-reinvestment tracker (`reinvest_tracker.py`), `setup_stripe_skus.py`, `deploy_hetzner.sh`.

## Non-Negotiable Guardrails
1. Every `/r/{token}` response (200 & 404) sends `X-Robots-Tag: noindex, nofollow`, `Referrer-Policy: no-referrer`, and `<meta name="robots" content="noindex, nofollow">`.
2. Observed technical behavior ONLY: forbid `\b(illegal|violations?|unlawful|non-compliant|breach\s+of\s+law|hipaa\s+violations?)\b` across all rendered HTML, PDFs, diffs, emails, outreach templates, and rulesets.
3. PCI Scope Split: `pci_merchant_managed = true` for `woocommerce`, `magento`, `bigcommerce`, `custom`; `false` for locked `shopify` checkouts.
4. Health-Data Ruleset (`sidecar/rules/health_data.json`): FTC Act Section 5 & State Health-Data Privacy frameworks only; never claim HIPAA violations on public pages.

## Complexity & Verification
- Cyclomatic / cognitive complexity `<= 10` per function across Rust (`clippy.toml`), Python (`ruff C901`), and TypeScript (`eslint complexity`).
- Verification: `cargo test --workspace && pytest sidecar/tests/ agents/tests/ && (cd web-ops && npm run build)` plus `node ~/.gemini/harness/gate.mjs`.
