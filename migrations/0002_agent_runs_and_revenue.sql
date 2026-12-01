-- SignalProof Unified Agent Tracking & Stripe Revenue Ledger (0002)

CREATE TABLE IF NOT EXISTS agent_runs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    agent_name TEXT NOT NULL,
    agent_kind TEXT NOT NULL CHECK (agent_kind IN ('build', 'revenue')),
    status TEXT NOT NULL CHECK (status IN ('running', 'idle', 'blocked', 'completed', 'failed', 'paused')),
    current_task TEXT NOT NULL,
    current_step TEXT NOT NULL DEFAULT '',
    progress_pct INT NOT NULL DEFAULT 0 CHECK (progress_pct BETWEEN 0 AND 100),
    repo_or_domain TEXT NOT NULL DEFAULT '',
    session_id TEXT NOT NULL UNIQUE,
    started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_heartbeat_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    completed_at TIMESTAMPTZ,
    metrics_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    error_message TEXT
);

CREATE INDEX IF NOT EXISTS idx_agent_runs_kind_heartbeat
    ON agent_runs (agent_kind, last_heartbeat_at DESC);

CREATE TABLE IF NOT EXISTS agent_controls (
    agent_name TEXT PRIMARY KEY,
    paused BOOLEAN NOT NULL DEFAULT FALSE,
    bounce_breaker_tripped BOOLEAN NOT NULL DEFAULT FALSE,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_by TEXT NOT NULL DEFAULT 'founder'
);

CREATE TABLE IF NOT EXISTS revenue_ledger (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    stripe_event_id TEXT UNIQUE,
    stripe_object_id TEXT NOT NULL,
    customer_email TEXT NOT NULL DEFAULT '',
    plan_tier TEXT NOT NULL DEFAULT 'single_setup_497',
    event_kind TEXT NOT NULL CHECK (event_kind IN ('setup_497', 'monitor_249', 'agency_499', 'refund', 'failed_payment')),
    amount_cents BIGINT NOT NULL,
    currency TEXT NOT NULL DEFAULT 'usd',
    occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE INDEX IF NOT EXISTS idx_revenue_ledger_occurred
    ON revenue_ledger (occurred_at DESC);
