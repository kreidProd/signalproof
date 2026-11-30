# TASK CARD — Rust Axum Control Plane (`crates/control-plane/`)

- **Allowed files:** `crates/control-plane/**` (do NOT touch `sidecar/`, `agents/`, `scripts/`, `web-ops/`, `migrations/`, or root configs).
- **Read-only references:** `.harness/SPEC.md`, `Cargo.toml`, `clippy.toml`, `migrations/0001_init.sql`.
- **Deliverables:**
  1. `crates/control-plane/Cargo.toml`, `crates/control-plane/Dockerfile`, `crates/control-plane/templates/report.html`.
  2. Modules: `lib.rs`, `main.rs`, `models.rs`, `guardrails.rs`, `dns.rs`, `db.rs` (`PgSignalRepo` + `InMemorySignalRepo`), `sidecar_client.rs`, `pci_csv.rs`, `storage.rs` (Supabase S3 SigV4 + Memory), `checkout.rs` (Option-A `$497` -> Day-31 `$249/mo` + `$499/mo` Agency), `webhooks.rs` (HMAC-SHA256 `Stripe-Signature` + idempotency + unlock + PDF/CSV + Resend), `mailer.rs`, `diff.rs`, `dispatcher.rs`, `cron/mod.rs`, `cron/regression.rs`, `cron/audit_log.rs`, `routes/mod.rs`, `routes/health.rs`, `routes/report.rs`, `routes/verify.rs`, `routes/ops.rs`, `routes/portal.rs`.
  3. Comprehensive unit & integration tests (including Postgres `SKIP LOCKED` test against `postgres://signalproof:signalproof@127.0.0.1:55432/signalproof`).
- **Verify commands:**
  - `cargo clippy --workspace --all-targets -- -D warnings`
  - `cargo test --workspace`
- **Constraints:** Cognitive complexity `<= 10` per function (`clippy.toml`). All `/r/{token}` responses emit `X-Robots-Tag: noindex, nofollow`, `Referrer-Policy: no-referrer`, and `<meta name="robots" content="noindex, nofollow">`.
