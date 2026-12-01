-- SignalProof Revenue Engine — Initial Schema (SP-1.2 / MAI-58)
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS targets (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    domain TEXT NOT NULL UNIQUE,
    canonical_url TEXT NOT NULL,
    vertical TEXT NOT NULL DEFAULT 'ecommerce',
    platform TEXT,
    cmp_vendor TEXT,
    pci_merchant_managed BOOLEAN NOT NULL DEFAULT FALSE,
    spf_record TEXT,
    dmarc_record TEXT,
    email_posture TEXT NOT NULL DEFAULT 'unknown',
    estimated_revenue_band TEXT,
    source TEXT NOT NULL DEFAULT 'manual',
    enrichment_status TEXT NOT NULL DEFAULT 'pending',
    contact_email TEXT,
    contact_name TEXT,
    contact_title TEXT,
    sequencer_status TEXT NOT NULL DEFAULT 'unsent',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS customers (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    email TEXT NOT NULL UNIQUE,
    company_name TEXT,
    stripe_customer_id TEXT UNIQUE,
    stripe_subscription_id TEXT,
    plan_tier TEXT NOT NULL CHECK (plan_tier IN ('single_setup_497', 'single_monitor_249', 'agency_499')),
    subscription_status TEXT NOT NULL DEFAULT 'active',
    portal_api_token TEXT NOT NULL UNIQUE,
    max_domains INT NOT NULL DEFAULT 1,
    trial_ends_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS scans (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    target_id UUID NOT NULL REFERENCES targets(id) ON DELETE CASCADE,
    report_token TEXT NOT NULL UNIQUE,
    scan_kind TEXT NOT NULL DEFAULT 'initial',
    parent_scan_id UUID REFERENCES scans(id),
    grade TEXT NOT NULL CHECK (grade IN ('A', 'B', 'Clean')),
    unlocked BOOLEAN NOT NULL DEFAULT FALSE,
    customer_id UUID REFERENCES customers(id),
    platform TEXT NOT NULL DEFAULT 'unknown',
    pci_merchant_managed BOOLEAN NOT NULL DEFAULT FALSE,
    cmp_vendor TEXT,
    opt_out_clicked BOOLEAN NOT NULL DEFAULT FALSE,
    gpc_sent BOOLEAN NOT NULL DEFAULT TRUE,
    pre_consent_tracker_count INT NOT NULL DEFAULT 0,
    post_optout_tracker_count INT NOT NULL DEFAULT 0,
    pci_script_count INT NOT NULL DEFAULT 0,
    missing_sri_count INT NOT NULL DEFAULT 0,
    csp_present BOOLEAN NOT NULL DEFAULT FALSE,
    mobile_cart_redirect_ok BOOLEAN NOT NULL DEFAULT TRUE,
    health_rules_triggered INT NOT NULL DEFAULT 0,
    observed_summary TEXT NOT NULL,
    evidence_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    before_screenshot_key TEXT,
    after_screenshot_key TEXT,
    fix_pack_pdf_key TEXT,
    pci_csv_key TEXT,
    proof_of_fix_pdf_key TEXT,
    scanned_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_scans_target_scanned_at ON scans (target_id, scanned_at DESC);
CREATE INDEX IF NOT EXISTS idx_scans_grade ON scans (grade);

CREATE TABLE IF NOT EXISTS scan_jobs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    target_id UUID NOT NULL REFERENCES targets(id) ON DELETE CASCADE,
    job_type TEXT NOT NULL DEFAULT 'initial_scan',
    status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'running', 'completed', 'failed', 'dead')),
    priority INT NOT NULL DEFAULT 0,
    attempts INT NOT NULL DEFAULT 0,
    max_attempts INT NOT NULL DEFAULT 3,
    health_data_mode BOOLEAN NOT NULL DEFAULT FALSE,
    parent_scan_id UUID REFERENCES scans(id),
    worker_id TEXT,
    last_error TEXT,
    run_after TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    locked_at TIMESTAMPTZ,
    completed_at TIMESTAMPTZ,
    result_scan_id UUID REFERENCES scans(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_scan_jobs_ready
    ON scan_jobs (priority DESC, run_after ASC, created_at ASC)
    WHERE status = 'queued';

CREATE TABLE IF NOT EXISTS monitored_domains (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    customer_id UUID NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
    target_id UUID NOT NULL REFERENCES targets(id) ON DELETE CASCADE,
    active BOOLEAN NOT NULL DEFAULT TRUE,
    cadence_days INT NOT NULL DEFAULT 7,
    last_scan_id UUID REFERENCES scans(id),
    last_checked_at TIMESTAMPTZ,
    next_check_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '7 days'),
    regression_alert_email TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (customer_id, target_id)
);

CREATE INDEX IF NOT EXISTS idx_monitored_domains_due
    ON monitored_domains (next_check_at ASC)
    WHERE active = TRUE;

CREATE TABLE IF NOT EXISTS webhook_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    provider TEXT NOT NULL DEFAULT 'stripe',
    event_id TEXT NOT NULL UNIQUE,
    event_type TEXT NOT NULL,
    payload JSONB NOT NULL,
    processed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    status TEXT NOT NULL DEFAULT 'processed'
);

CREATE TABLE IF NOT EXISTS agent_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    agent_name TEXT NOT NULL,
    severity TEXT NOT NULL CHECK (severity IN ('info', 'warn', 'critical')),
    event_type TEXT NOT NULL,
    message TEXT NOT NULL,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_agent_events_created_at ON agent_events (created_at DESC);
