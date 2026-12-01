# Antigravity Handoff — CommandDesk Reboot Ops Workspace & SOP Automation

## 1. What Was Built

CommandDesk (`/Users/kendallreid/dev/signalproof/commanddesk`) now runs as a **dual-workspace** Attio × Linear × Notion desktop app (`127.0.0.1:4141`):

1. **`SignalProof` (`MAI`)**: Existing Linear-speed issue tracker, Kanban board, Milestones timeline, and SignalProof Agent Command Center — preserved untouched.
2. **`Reboot Ops`**: Six dedicated views in the sidebar switcher:
   - **Overview & Clients** (`src/components/reboot/RebootOverview.tsx`): Unified KPI strip + **All Clients** table (spend, leads, inspections, signed, CPI, pace ring, 10,000-trial Monte Carlo `P(hit goal)`, health badge, next action).
   - **Google Ads SOP** (`src/components/reboot/RebootSopView.tsx`): Trigger Gate + Phases 1–4 (`trigger_gate` → `phase_1_intake` → `phase_2_plan` → `phase_3_build` → `phase_4_launch`) with 1-click read-only runs and owner gate approvals.
   - **SEO / GEO SOP** (`src/components/reboot/RebootSopView.tsx`): Trigger Gate + Stages 0–5 (`trigger_gate` → `stage_0_access` → `stage_1_kw_map` → `stage_2_gbp` → `stage_3_website` → `stage_4_citations` → `stage_5_run`) enforcing R01–R18 rulings.
   - **COO Desk** (`src/components/reboot/RebootCooDesk.tsx`): Propose-only agent fleet, job heartbeats & incident alerts, NWS storm readiness, and `ads_change_log` bet verdicts.
   - **CRO Desk** (`src/components/reboot/RebootCroDesk.tsx`): `Connects → Booked → Showed → Closed` funnel, Book Rate (`≤ 100%`), `$1M+` (`>= 70` Google reviews) pipeline band, and 10,000-trial Monte Carlo MRR forecast (`P10 / P50 / P90`).
   - **Approvals & Runs** (`src/components/reboot/RebootApprovalsView.tsx`): Owner-gated approval queue with optimistic `action_hash` concurrency guard + live agent runs feed.

---

## 2. Backend Architecture & Safety Boundaries

- **Rust API (`src-tauri/src/api.rs`)**:
  - `GET /api/reboot/overview`
  - `GET /api/reboot/sops`
  - `POST /api/reboot/sops/run-readonly`
  - `POST /api/reboot/sops/gate-decide`
  - `GET /api/reboot/coo`
  - `GET /api/reboot/cro`
  - `GET /api/reboot/approvals`
  - `POST /api/reboot/approvals/:id/decide`
  - `GET /api/reboot/monte-carlo`
- **Live Supabase Bridge (`src-tauri/src/reboot_ops.rs`)**:
  - Reads `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `ROOFER_CRM_SUPABASE_URL`, `ROOFER_CRM_SERVICE_ROLE_KEY` from process env or `/Users/kendallreid/dev/reboot-automation-hub/.env` (set `COMMANDDESK_REBOOT_FORCE_FALLBACK=1` for offline/CI runs).
  - **Hard boundary**: Never reads `public.ads_credentials`; never returns customer PII from `roofer-crm`; **Approve/Decline** writes ONLY to `public.approvals` (`status`, `decided_by`, `decided_at`, `decline_reason`) after verifying `status == 'pending'`, `expires_at > now`, and `action_hash` match (`409 Conflict` on mismatch).
- **Monte Carlo Engine (`src-tauri/src/monte_carlo.rs`)**:
  - Pure-Rust deterministic `Xorshift64Star` + Box-Muller simulator (zero external crates), 10,000 trials per roofer pace forecast, 10,000 trials per CRO funnel forecast, and 10,000-trial operational stress simulation (`run_ops_stress_simulation`).
- **Read-Only SOP Runner (`scripts/reboot_sop_runner.py`)**:
  - Enforces `--mode readonly` (rejects any other mode with exit code 2).
  - Evaluates Google Ads SOP (100-search gate, H1-only RSA pinning, Texas Ins. Code / no-25%-rule copy guard) and SEO/GEO SOP (R01–R18 rulings) and persists gate packets into SQLite (`002_reboot_ops.sql`).

---

## 3. Verification Commands (Next Antigravity Session)

```bash
cd /Users/kendallreid/dev/signalproof/commanddesk
cargo clippy --offline --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings
cargo test --offline --manifest-path src-tauri/Cargo.toml
python3 -m pytest scripts/test_reboot_sop_runner.py -v
npm run typecheck && npm run lint && npm test -- --run && npm run build
python3 scripts/mutation_check.py
python3 scripts/overnight_runner.py
```

---

## 4. Extension Points for Next Session

1. **Live Google Ads Keyword Planner / DocuSeal / GBP connectors inside `scripts/reboot_sop_runner.py`**: Wire live read-only pulls from `reboot-google-ads-scripts` and DocuSeal into `phase_1_intake`, `phase_2_plan`, and `stage_1_kw_map` while keeping `--mode readonly` and owner gate approval mandatory.
2. **GitHub PR & Cloud Sync**: Review `git diff` on `feat/commanddesk-reboot-ops`, then push and open PR after Kendall's explicit approval.
