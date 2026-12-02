# SignalProof Production Flip Checklist (`MAI-60` — 5-Minute Go-Live)

Everything in `signalproof/` runs 100% locally against Docker Postgres + Playwright Chromium mocks. Follow these steps to flip production live on a 4 GB Hetzner VPS + Cloudflare Pages.

## 1. Required Production Environment Variables (`.env` on Hetzner VPS)

| Variable | Description | Source / Format |
| :--- | :--- | :--- |
| `DATABASE_URL` | Managed Postgres / Supabase pooled connection string | `postgres://user:pass@host:5432/postgres?sslmode=require` |
| `SIDECAR_URL` | Internal Docker service URL (keep `http://sidecar:8001` in prod) | `http://sidecar:8001` |
| `SIDECAR_SHARED_SECRET` | Shared HMAC/bearer secret between `control-plane` and `sidecar` | `openssl rand -hex 32` |
| `PUBLIC_BASE_URL` | Public HTTPS origin served by Caddy | `https://reports.signalproof.io` |
| `CA_PROXY_URL` | Primary California residential proxy URL for Playwright contexts | `http://user:pass@ca-proxy.provider:port` |
| `CA_PROXY_POOL` | Comma-separated backup CA proxy URLs for `watchdog.py` rotation | `http://...,http://...` |
| `STRIPE_SECRET_KEY` | Live Stripe secret key | `sk_live_...` |
| `STRIPE_WEBHOOK_SECRET` | Stripe signing secret for `POST /api/webhooks/stripe` | `whsec_...` |
| `STRIPE_PRICE_SETUP_497` | `$497` one-time Fix Pack setup price ID | Output of `setup_stripe_skus.py` |
| `STRIPE_PRICE_MONITOR_249` | `$249/mo` Day-31 recurring monitoring price ID | Output of `setup_stripe_skus.py` |
| `STRIPE_PRICE_AGENCY_499` | `$499/mo` 15-site Agency Portal price ID | Output of `setup_stripe_skus.py` |
| `RESEND_API_KEY` | Live Resend API key | `re_...` |
| `RESEND_FROM_EMAIL` | Verified Resend sender address | `reports@signalproof.io` |
| `SUPABASE_S3_ENDPOINT` | Supabase Storage S3-compatible endpoint | `https://ngoiszufojaeijomcxmz.supabase.co/storage/v1/s3` |
| `SUPABASE_S3_REGION` | Storage region | `us-east-1` |
| `SUPABASE_S3_BUCKET` | Private bucket for PDFs, CSVs, and screenshots | `signalproof-artifacts` |
| `SUPABASE_S3_ACCESS_KEY` | Supabase S3 access key ID | From Supabase Storage Settings |
| `SUPABASE_S3_SECRET_KEY` | Supabase S3 secret access key | From Supabase Storage Settings |
| `OPS_API_TOKEN` | Bearer token guarding `/api/ops/*` | `openssl rand -hex 32` |
| `TREG_API_KEY` | `treg.to` contact enrichment API key (Grade-A targets only) | From `treg.to` |
| `SEQUENCER_API_KEY` | Outbound sequencer API key | From sequencer |
| `SEQUENCER_WEBHOOK_URL` | Sequencer lead-push webhook URL | `https://...` |
| `LINEAR_API_KEY` | Linear GraphQL API key for `watchdog.py` escalations | `lin_api_...` |
| `LINEAR_TEAM_ID` | Linear team ID (`MAI`) | `MAI` |
| `COMMANDDESK_MCP_URL` | Local/tunnel CommandDesk MCP endpoint (optional) | `http://127.0.0.1:4141/mcp` |
| `HEALTH_DATA_MODE` | Global default (`false`; per-job toggle overrides) | `false` |

## 2. Create Stripe SKUs & Webhook (1 Minute)
```bash
STRIPE_SECRET_KEY=sk_live_... python3 scripts/setup_stripe_skus.py
```
Copy the printed `STRIPE_PRICE_SETUP_497`, `STRIPE_PRICE_MONITOR_249`, and `STRIPE_PRICE_AGENCY_499` values into `.env`.
In the Stripe Dashboard, register `https://reports.signalproof.io/api/webhooks/stripe` listening for `checkout.session.completed`, `customer.subscription.updated`, and `customer.subscription.deleted`, and set `STRIPE_WEBHOOK_SECRET`.

## 3. Deploy to 4 GB VPS — GCP `e2-medium` ($40/mo Credits) or Hetzner (2 Minutes)
1. Copy `.env`, `migrations/0001_init.sql`, and `migrations/0002_agent_runs_and_revenue.sql` to the VPS, and apply **both** migrations to your production Postgres database:
   ```bash
   psql "$DATABASE_URL" -f migrations/0001_init.sql
   psql "$DATABASE_URL" -f migrations/0002_agent_runs_and_revenue.sql
   ```
2. Update `Caddyfile` `:80` block to your domain (`reports.signalproof.io`) for automatic TLS, and point an `A` record to your VM's static IP.
3. For **GCP (`e2-medium`, 4 GB RAM, covered by $40/mo Google Developer Program credits)**, provision Ubuntu 24.04 with HTTP/HTTPS firewall tags (`http-server,https-server`), install Docker + Compose, and deploy with `./scripts/deploy_gcp.sh` (or `./scripts/deploy_hetzner.sh` for Hetzner).
This builds and starts `caddy` (`128m`), `control-plane` (`96m`), and `sidecar` (`3200m`, `shm_size: 1gb`, `MAX_CONCURRENT_CONTEXTS=4`, `SCAN_TIMEOUT_SECONDS=45`) with `sidecar:8001` internal-only.

## 3b. Run the Outreach Pipeline (Harvest -> Scan -> Enrich Grade A -> Sync Sequencer)
- **Harvest seed domains:** Calls `POST /api/ops/enqueue` with `Authorization: Bearer $OPS_API_TOKEN`.
- **Fetch Grade-A leads:** `GET /api/ops/leads?grade=A&limit=100` returns latest scanned targets joined with `report_token`, `report_url`, `observed_summary`, `enrichment_status`, and `sequencer_status`.
- **Persist enrichment / sync state:** `POST /api/ops/targets/:id/outreach` updates `enrichment_status`, `contact_email`, `contact_name`, `contact_title`, and `sequencer_status` so reruns never double-enrich or double-email.
- **Unlocked report downloads & 1-click cancel:** Unlocked `/r/{token}` pages serve artifacts via `GET /r/{token}/artifacts/{fix_pack.pdf|pci_script_inventory.csv|proof_of_fix.pdf}` and launch Stripe's Billing Portal via `POST /api/billing-portal/{token}`.

## 4. Deploy `web-ops/` to Cloudflare Pages (1 Minute)
- **Root directory:** `web-ops`
- **Build command:** `npm run build`
- **Build output directory:** `dist`
- **SPA routing:** `web-ops/public/_redirects` (`/* /index.html 200`) is already included.
- **Env vars:** `VITE_API_BASE_URL=https://reports.signalproof.io`, `VITE_OPS_TOKEN=<OPS_API_TOKEN>`.

## 5. Enable 5-Minute Watchdog Cron (1 Minute)
```cron
*/5 * * * * cd /opt/signalproof && /opt/signalproof/.venv/bin/python -m agents.watchdog >> /var/log/signalproof-watchdog.log 2>&1
```

## 6. Gemini MCP Server (`signalproof-mcp`)
- Stdio MCP server: `mcp_server/server.py` (invoked via `scripts/signalproof-mcp`).
- Registered as `signalproof` in `~/.gemini/antigravity/mcp_config.json` and `~/.gemini/settings.json` (run `.venv/bin/python scripts/register_gemini_mcp.py` to re-sync).
- Reads `SIGNALPROOF_CONTROL_PLANE_URL` (`http://127.0.0.1:18080`), `SIGNALPROOF_SIDECAR_URL` (`http://127.0.0.1:18001`), `SIGNALPROOF_OPS_TOKEN` / `OPS_API_TOKEN`, `SIGNALPROOF_PORTAL_TOKEN`, and `SIGNALPROOF_SIDECAR_SECRET` / `SIDECAR_SHARED_SECRET` from env or repo `.env`.
- Exposes 15 tools including `signalproof_ops_dashboard`, `signalproof_report_agent_progress`, `signalproof_control_agent`, `signalproof_health`, `signalproof_scan_now`, `signalproof_verify_fix`, `signalproof_reinvest_status`, `signalproof_watchdog_check`, and `signalproof_validate_copy`.

## 7. Mac + Phone PWA Command Center
- **Install on iPhone / Android:** Open the deployed Cloudflare Pages `web-ops/` URL in Safari/Chrome, sign in with `OPS_API_TOKEN` (stored in browser `localStorage`), and tap **Share -> Add to Home Screen** (`web-ops/public/manifest.webmanifest`).
- **Mac Local + Phone Tunnel:** To view your Mac's local `control-plane` (`127.0.0.1:18080`) from your phone before Hetzner deploy, point `cloudflared tunnel --url http://127.0.0.1:18080` at it and set `VITE_API_BASE_URL` to the HTTPS tunnel URL.


