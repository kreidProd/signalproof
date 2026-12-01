use std::collections::{HashMap, HashSet};
use std::sync::Arc;

use async_trait::async_trait;
use chrono::{DateTime, Duration, Utc};
use sqlx::{PgPool, Postgres, Transaction};
use thiserror::Error;
use tokio::sync::RwLock;
use uuid::Uuid;

use crate::guardrails::pci_scope_for_platform;
use crate::models::{
    AgentControl, AgentEvent, AgentHeartbeatInput, AgentRun, Customer, DueMonitoredDomain,
    MonitoredDomain, NewAgentEvent, NewCustomer, NewRevenueEntry, NewScan, NewScanJob, NewTarget,
    OpsLeadRow, OpsOverview, PortalDomainSummary, RevenueDashboardSummary, RevenueLedgerEntry,
    Scan, ScanJob, ScanWithTarget, Target, UpdateTargetOutreachInput,
};

#[derive(Debug, Error)]
pub enum RepoError {
    #[error("database error: {0}")]
    Sqlx(#[from] sqlx::Error),
    #[error("record not found: {0}")]
    NotFound(String),
}

#[async_trait]
pub trait SignalRepo: Send + Sync {
    async fn claim_next_scan_job(&self, worker_id: &str) -> Result<Option<ScanJob>, RepoError>;
    async fn complete_scan_job(&self, job_id: Uuid, result_scan_id: Uuid)
        -> Result<(), RepoError>;
    async fn fail_scan_job(&self, job_id: Uuid, error: &str) -> Result<(), RepoError>;
    async fn enqueue_scan_job(&self, job: NewScanJob) -> Result<ScanJob, RepoError>;
    async fn get_target_by_id(&self, id: Uuid) -> Result<Option<Target>, RepoError>;
    async fn upsert_target(&self, target: NewTarget) -> Result<Target, RepoError>;
    async fn update_target_dns(
        &self,
        target_id: Uuid,
        spf: Option<&str>,
        dmarc: Option<&str>,
        posture: &str,
    ) -> Result<(), RepoError>;
    async fn insert_scan(&self, scan: NewScan) -> Result<Scan, RepoError>;
    async fn get_scan_by_token(&self, token: &str) -> Result<Option<ScanWithTarget>, RepoError>;
    async fn get_scan_by_id(&self, id: Uuid) -> Result<Option<Scan>, RepoError>;
    async fn unlock_scan(
        &self,
        token: &str,
        customer_id: Uuid,
        fix_pack_key: Option<&str>,
        pci_csv_key: Option<&str>,
    ) -> Result<Option<Scan>, RepoError>;
    async fn update_scan_proof_of_fix(&self, scan_id: Uuid, proof_key: &str)
        -> Result<(), RepoError>;
    async fn upsert_customer(&self, customer: NewCustomer) -> Result<Customer, RepoError>;
    async fn get_customer_by_portal_token(&self, token: &str)
        -> Result<Option<Customer>, RepoError>;
    async fn get_customer_by_id(&self, id: Uuid) -> Result<Option<Customer>, RepoError>;
    async fn record_webhook_event(
        &self,
        provider: &str,
        event_id: &str,
        event_type: &str,
        payload: serde_json::Value,
    ) -> Result<bool, RepoError>;
    async fn enroll_monitored_domain(
        &self,
        customer_id: Uuid,
        target_id: Uuid,
        last_scan_id: Option<Uuid>,
        alert_email: Option<&str>,
    ) -> Result<MonitoredDomain, RepoError>;
    async fn list_due_monitored_domains(
        &self,
        now: DateTime<Utc>,
        limit: i64,
    ) -> Result<Vec<DueMonitoredDomain>, RepoError>;
    async fn list_active_monitored_domains(&self) -> Result<Vec<DueMonitoredDomain>, RepoError>;
    async fn mark_monitored_domain_checked(
        &self,
        id: Uuid,
        last_scan_id: Uuid,
        next_check_at: DateTime<Utc>,
    ) -> Result<(), RepoError>;
    async fn get_ops_overview(&self) -> Result<OpsOverview, RepoError>;
    async fn list_ops_targets(&self, limit: i64) -> Result<Vec<Target>, RepoError>;
    async fn list_ops_leads(
        &self,
        grade_filter: Option<&str>,
        limit: i64,
    ) -> Result<Vec<OpsLeadRow>, RepoError>;
    async fn update_target_outreach(
        &self,
        target_id: Uuid,
        input: UpdateTargetOutreachInput,
    ) -> Result<Option<Target>, RepoError>;
    async fn list_agent_events(&self, limit: i64) -> Result<Vec<AgentEvent>, RepoError>;
    async fn insert_agent_event(&self, event: NewAgentEvent) -> Result<AgentEvent, RepoError>;
    async fn list_customer_domains(
        &self,
        customer_id: Uuid,
    ) -> Result<Vec<PortalDomainSummary>, RepoError>;
    async fn count_customer_domains(&self, customer_id: Uuid) -> Result<i64, RepoError>;
    async fn get_customer_domain_by_id(
        &self,
        customer_id: Uuid,
        monitored_id: Uuid,
    ) -> Result<Option<MonitoredDomain>, RepoError>;
    async fn upsert_agent_run(&self, input: AgentHeartbeatInput) -> Result<AgentRun, RepoError>;
    async fn list_agent_runs(
        &self,
        kind_filter: Option<&str>,
        limit: i64,
    ) -> Result<Vec<AgentRun>, RepoError>;
    async fn upsert_agent_control(
        &self,
        agent_name: &str,
        paused: Option<bool>,
        reset_bounce_breaker: Option<bool>,
        updated_by: &str,
    ) -> Result<AgentControl, RepoError>;
    async fn list_agent_controls(&self) -> Result<Vec<AgentControl>, RepoError>;
    async fn insert_revenue_entry(
        &self,
        entry: NewRevenueEntry,
    ) -> Result<Option<RevenueLedgerEntry>, RepoError>;
    async fn list_revenue_entries(&self, limit: i64) -> Result<Vec<RevenueLedgerEntry>, RepoError>;
    async fn compute_revenue_summary(&self) -> Result<RevenueDashboardSummary, RepoError>;
}

#[derive(Clone)]
pub struct PgSignalRepo {
    pool: PgPool,
}

impl PgSignalRepo {
    pub fn new(pool: PgPool) -> Self {
        Self { pool }
    }

    pub fn pool(&self) -> &PgPool {
        &self.pool
    }

    async fn fetch_due_rows(
        &self,
        tx: Option<DateTime<Utc>>,
        limit: i64,
    ) -> Result<Vec<MonitoredDomain>, RepoError> {
        let rows = match tx {
            Some(now) => {
                sqlx::query_as::<_, MonitoredDomain>(
                    "SELECT * FROM monitored_domains WHERE active = TRUE AND next_check_at <= $1 ORDER BY next_check_at ASC LIMIT $2",
                )
                .bind(now)
                .bind(limit)
                .fetch_all(&self.pool)
                .await?
            }
            None => {
                sqlx::query_as::<_, MonitoredDomain>(
                    "SELECT * FROM monitored_domains WHERE active = TRUE ORDER BY created_at ASC LIMIT $1",
                )
                .bind(limit)
                .fetch_all(&self.pool)
                .await?
            }
        };
        Ok(rows)
    }

    async fn hydrate_due_domains(
        &self,
        rows: Vec<MonitoredDomain>,
    ) -> Result<Vec<DueMonitoredDomain>, RepoError> {
        let mut out = Vec::with_capacity(rows.len());
        for monitored in rows {
            let target = sqlx::query_as::<_, Target>("SELECT * FROM targets WHERE id = $1")
                .bind(monitored.target_id)
                .fetch_optional(&self.pool)
                .await?;
            let customer = sqlx::query_as::<_, Customer>("SELECT * FROM customers WHERE id = $1")
                .bind(monitored.customer_id)
                .fetch_optional(&self.pool)
                .await?;
            if let (Some(target), Some(customer)) = (target, customer) {
                out.push(DueMonitoredDomain {
                    monitored,
                    target,
                    customer,
                });
            }
        }
        Ok(out)
    }
}

#[async_trait]
impl SignalRepo for PgSignalRepo {
    async fn claim_next_scan_job(&self, worker_id: &str) -> Result<Option<ScanJob>, RepoError> {
        let mut tx: Transaction<'_, Postgres> = self.pool.begin().await?;
        let candidate = sqlx::query_as::<_, ScanJob>(
            "SELECT * FROM scan_jobs WHERE status = 'queued' AND run_after <= NOW() ORDER BY priority DESC, run_after ASC, created_at ASC FOR UPDATE SKIP LOCKED LIMIT 1",
        )
        .fetch_optional(&mut *tx)
        .await?;

        let Some(job) = candidate else {
            tx.commit().await?;
            return Ok(None);
        };

        let updated = sqlx::query_as::<_, ScanJob>(
            "UPDATE scan_jobs SET status = 'running', attempts = attempts + 1, worker_id = $2, locked_at = NOW() WHERE id = $1 RETURNING *",
        )
        .bind(job.id)
        .bind(worker_id)
        .fetch_one(&mut *tx)
        .await?;

        tx.commit().await?;
        Ok(Some(updated))
    }

    async fn complete_scan_job(
        &self,
        job_id: Uuid,
        result_scan_id: Uuid,
    ) -> Result<(), RepoError> {
        sqlx::query(
            "UPDATE scan_jobs SET status = 'completed', completed_at = NOW(), result_scan_id = $2 WHERE id = $1",
        )
        .bind(job_id)
        .bind(result_scan_id)
        .execute(&self.pool)
        .await?;
        Ok(())
    }

    async fn fail_scan_job(&self, job_id: Uuid, error: &str) -> Result<(), RepoError> {
        sqlx::query(
            "UPDATE scan_jobs SET status = CASE WHEN attempts >= max_attempts THEN 'dead' ELSE 'failed' END, last_error = $2 WHERE id = $1",
        )
        .bind(job_id)
        .bind(error)
        .execute(&self.pool)
        .await?;
        Ok(())
    }

    async fn enqueue_scan_job(&self, job: NewScanJob) -> Result<ScanJob, RepoError> {
        let row = sqlx::query_as::<_, ScanJob>(
            "INSERT INTO scan_jobs (target_id, job_type, priority, health_data_mode, parent_scan_id) VALUES ($1, $2, $3, $4, $5) RETURNING *",
        )
        .bind(job.target_id)
        .bind(job.job_type)
        .bind(job.priority)
        .bind(job.health_data_mode)
        .bind(job.parent_scan_id)
        .fetch_one(&self.pool)
        .await?;
        Ok(row)
    }

    async fn get_target_by_id(&self, id: Uuid) -> Result<Option<Target>, RepoError> {
        let row = sqlx::query_as::<_, Target>("SELECT * FROM targets WHERE id = $1")
            .bind(id)
            .fetch_optional(&self.pool)
            .await?;
        Ok(row)
    }

    async fn upsert_target(&self, target: NewTarget) -> Result<Target, RepoError> {
        let pci = target
            .platform
            .as_deref()
            .is_some_and(pci_scope_for_platform);
        let row = sqlx::query_as::<_, Target>(
            "INSERT INTO targets (domain, canonical_url, vertical, platform, pci_merchant_managed, source)
             VALUES ($1, $2, $3, $4, $5, $6)
             ON CONFLICT (domain) DO UPDATE SET canonical_url = EXCLUDED.canonical_url, updated_at = NOW()
             RETURNING *",
        )
        .bind(target.domain)
        .bind(target.canonical_url)
        .bind(target.vertical)
        .bind(target.platform)
        .bind(pci)
        .bind(target.source)
        .fetch_one(&self.pool)
        .await?;
        Ok(row)
    }

    async fn update_target_dns(
        &self,
        target_id: Uuid,
        spf: Option<&str>,
        dmarc: Option<&str>,
        posture: &str,
    ) -> Result<(), RepoError> {
        sqlx::query(
            "UPDATE targets SET spf_record = $2, dmarc_record = $3, email_posture = $4, updated_at = NOW() WHERE id = $1",
        )
        .bind(target_id)
        .bind(spf)
        .bind(dmarc)
        .bind(posture)
        .execute(&self.pool)
        .await?;
        Ok(())
    }

    async fn insert_scan(&self, scan: NewScan) -> Result<Scan, RepoError> {
        let row = sqlx::query_as::<_, Scan>(
            "INSERT INTO scans (
                target_id, report_token, scan_kind, parent_scan_id, grade, unlocked, customer_id,
                platform, pci_merchant_managed, cmp_vendor, opt_out_clicked, gpc_sent,
                pre_consent_tracker_count, post_optout_tracker_count, pci_script_count,
                missing_sri_count, csp_present, mobile_cart_redirect_ok, health_rules_triggered,
                observed_summary, evidence_json, before_screenshot_key, after_screenshot_key
            ) VALUES (
                $1, $2, $3, $4, $5, $6, $7,
                $8, $9, $10, $11, $12,
                $13, $14, $15,
                $16, $17, $18, $19,
                $20, $21, $22, $23
            ) RETURNING *",
        )
        .bind(scan.target_id)
        .bind(scan.report_token)
        .bind(scan.scan_kind)
        .bind(scan.parent_scan_id)
        .bind(scan.grade)
        .bind(scan.unlocked)
        .bind(scan.customer_id)
        .bind(scan.platform)
        .bind(scan.pci_merchant_managed)
        .bind(scan.cmp_vendor)
        .bind(scan.opt_out_clicked)
        .bind(scan.gpc_sent)
        .bind(scan.pre_consent_tracker_count)
        .bind(scan.post_optout_tracker_count)
        .bind(scan.pci_script_count)
        .bind(scan.missing_sri_count)
        .bind(scan.csp_present)
        .bind(scan.mobile_cart_redirect_ok)
        .bind(scan.health_rules_triggered)
        .bind(scan.observed_summary)
        .bind(scan.evidence_json)
        .bind(scan.before_screenshot_key)
        .bind(scan.after_screenshot_key)
        .fetch_one(&self.pool)
        .await?;
        Ok(row)
    }

    async fn get_scan_by_token(&self, token: &str) -> Result<Option<ScanWithTarget>, RepoError> {
        let scan = sqlx::query_as::<_, Scan>("SELECT * FROM scans WHERE report_token = $1")
            .bind(token)
            .fetch_optional(&self.pool)
            .await?;
        let Some(scan) = scan else {
            return Ok(None);
        };
        let target = sqlx::query_as::<_, Target>("SELECT * FROM targets WHERE id = $1")
            .bind(scan.target_id)
            .fetch_one(&self.pool)
            .await?;
        Ok(Some(ScanWithTarget { scan, target }))
    }

    async fn get_scan_by_id(&self, id: Uuid) -> Result<Option<Scan>, RepoError> {
        let scan = sqlx::query_as::<_, Scan>("SELECT * FROM scans WHERE id = $1")
            .bind(id)
            .fetch_optional(&self.pool)
            .await?;
        Ok(scan)
    }

    async fn unlock_scan(
        &self,
        token: &str,
        customer_id: Uuid,
        fix_pack_key: Option<&str>,
        pci_csv_key: Option<&str>,
    ) -> Result<Option<Scan>, RepoError> {
        let row = sqlx::query_as::<_, Scan>(
            "UPDATE scans SET unlocked = TRUE, customer_id = $2, fix_pack_pdf_key = COALESCE($3, fix_pack_pdf_key), pci_csv_key = COALESCE($4, pci_csv_key) WHERE report_token = $1 RETURNING *",
        )
        .bind(token)
        .bind(customer_id)
        .bind(fix_pack_key)
        .bind(pci_csv_key)
        .fetch_optional(&self.pool)
        .await?;
        Ok(row)
    }

    async fn update_scan_proof_of_fix(
        &self,
        scan_id: Uuid,
        proof_key: &str,
    ) -> Result<(), RepoError> {
        sqlx::query("UPDATE scans SET proof_of_fix_pdf_key = $2 WHERE id = $1")
            .bind(scan_id)
            .bind(proof_key)
            .execute(&self.pool)
            .await?;
        Ok(())
    }

    async fn upsert_customer(&self, customer: NewCustomer) -> Result<Customer, RepoError> {
        let row = sqlx::query_as::<_, Customer>(
            "INSERT INTO customers (email, company_name, stripe_customer_id, stripe_subscription_id, plan_tier, subscription_status, portal_api_token, max_domains, trial_ends_at)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
             ON CONFLICT (email) DO UPDATE SET
                stripe_customer_id = COALESCE(EXCLUDED.stripe_customer_id, customers.stripe_customer_id),
                stripe_subscription_id = COALESCE(EXCLUDED.stripe_subscription_id, customers.stripe_subscription_id),
                plan_tier = EXCLUDED.plan_tier,
                subscription_status = EXCLUDED.subscription_status,
                max_domains = EXCLUDED.max_domains,
                trial_ends_at = COALESCE(EXCLUDED.trial_ends_at, customers.trial_ends_at),
                updated_at = NOW()
             RETURNING *",
        )
        .bind(customer.email)
        .bind(customer.company_name)
        .bind(customer.stripe_customer_id)
        .bind(customer.stripe_subscription_id)
        .bind(customer.plan_tier)
        .bind(customer.subscription_status)
        .bind(customer.portal_api_token)
        .bind(customer.max_domains)
        .bind(customer.trial_ends_at)
        .fetch_one(&self.pool)
        .await?;
        Ok(row)
    }

    async fn get_customer_by_portal_token(
        &self,
        token: &str,
    ) -> Result<Option<Customer>, RepoError> {
        let row =
            sqlx::query_as::<_, Customer>("SELECT * FROM customers WHERE portal_api_token = $1")
                .bind(token)
                .fetch_optional(&self.pool)
                .await?;
        Ok(row)
    }

    async fn get_customer_by_id(&self, id: Uuid) -> Result<Option<Customer>, RepoError> {
        let row = sqlx::query_as::<_, Customer>("SELECT * FROM customers WHERE id = $1")
            .bind(id)
            .fetch_optional(&self.pool)
            .await?;
        Ok(row)
    }

    async fn record_webhook_event(
        &self,
        provider: &str,
        event_id: &str,
        event_type: &str,
        payload: serde_json::Value,
    ) -> Result<bool, RepoError> {
        let res = sqlx::query(
            "INSERT INTO webhook_events (provider, event_id, event_type, payload) VALUES ($1, $2, $3, $4) ON CONFLICT (event_id) DO NOTHING",
        )
        .bind(provider)
        .bind(event_id)
        .bind(event_type)
        .bind(payload)
        .execute(&self.pool)
        .await?;
        Ok(res.rows_affected() > 0)
    }

    async fn enroll_monitored_domain(
        &self,
        customer_id: Uuid,
        target_id: Uuid,
        last_scan_id: Option<Uuid>,
        alert_email: Option<&str>,
    ) -> Result<MonitoredDomain, RepoError> {
        let row = sqlx::query_as::<_, MonitoredDomain>(
            "INSERT INTO monitored_domains (customer_id, target_id, last_scan_id, regression_alert_email)
             VALUES ($1, $2, $3, $4)
             ON CONFLICT (customer_id, target_id) DO UPDATE SET
                active = TRUE,
                last_scan_id = COALESCE(EXCLUDED.last_scan_id, monitored_domains.last_scan_id),
                regression_alert_email = COALESCE(EXCLUDED.regression_alert_email, monitored_domains.regression_alert_email)
             RETURNING *",
        )
        .bind(customer_id)
        .bind(target_id)
        .bind(last_scan_id)
        .bind(alert_email)
        .fetch_one(&self.pool)
        .await?;
        Ok(row)
    }

    async fn list_due_monitored_domains(
        &self,
        now: DateTime<Utc>,
        limit: i64,
    ) -> Result<Vec<DueMonitoredDomain>, RepoError> {
        let rows = self.fetch_due_rows(Some(now), limit).await?;
        self.hydrate_due_domains(rows).await
    }

    async fn list_active_monitored_domains(&self) -> Result<Vec<DueMonitoredDomain>, RepoError> {
        let rows = self.fetch_due_rows(None, 500).await?;
        self.hydrate_due_domains(rows).await
    }

    async fn mark_monitored_domain_checked(
        &self,
        id: Uuid,
        last_scan_id: Uuid,
        next_check_at: DateTime<Utc>,
    ) -> Result<(), RepoError> {
        sqlx::query(
            "UPDATE monitored_domains SET last_scan_id = $2, last_checked_at = NOW(), next_check_at = $3 WHERE id = $1",
        )
        .bind(id)
        .bind(last_scan_id)
        .bind(next_check_at)
        .execute(&self.pool)
        .await?;
        Ok(())
    }

    async fn get_ops_overview(&self) -> Result<OpsOverview, RepoError> {
        let row = sqlx::query_as::<_, OpsOverview>(
            "SELECT
                (SELECT COUNT(*) FROM targets) AS total_targets,
                (SELECT COUNT(*) FROM scans WHERE grade = 'A') AS grade_a_scans,
                (SELECT COUNT(*) FROM scans WHERE grade = 'B') AS grade_b_scans,
                (SELECT COUNT(*) FROM scans WHERE grade = 'Clean') AS clean_scans,
                (SELECT COUNT(*) FROM scan_jobs WHERE status = 'queued') AS queued_jobs,
                (SELECT COUNT(*) FROM customers WHERE subscription_status = 'active') AS active_customers,
                (SELECT COUNT(*) FROM monitored_domains WHERE active = TRUE) AS monitored_domains",
        )
        .fetch_one(&self.pool)
        .await?;
        Ok(row)
    }

    async fn list_ops_targets(&self, limit: i64) -> Result<Vec<Target>, RepoError> {
        let rows = sqlx::query_as::<_, Target>(
            "SELECT * FROM targets ORDER BY created_at DESC LIMIT $1",
        )
        .bind(limit)
        .fetch_all(&self.pool)
        .await?;
        Ok(rows)
    }

    async fn list_ops_leads(
        &self,
        grade_filter: Option<&str>,
        limit: i64,
    ) -> Result<Vec<OpsLeadRow>, RepoError> {
        let rows = sqlx::query_as::<_, OpsLeadRow>(
            "SELECT * FROM (
                SELECT DISTINCT ON (t.id)
                    t.id AS target_id,
                    t.domain,
                    t.vertical,
                    s.grade,
                    s.platform,
                    s.pci_merchant_managed,
                    s.pre_consent_tracker_count,
                    s.post_optout_tracker_count,
                    s.pci_script_count,
                    s.missing_sri_count,
                    s.observed_summary,
                    s.report_token,
                    t.enrichment_status,
                    t.contact_email,
                    t.contact_name,
                    t.contact_title,
                    t.sequencer_status,
                    s.scanned_at
                FROM targets t
                JOIN scans s ON s.target_id = t.id
                ORDER BY t.id, s.scanned_at DESC
            ) latest
            WHERE ($1::TEXT IS NULL OR latest.grade = $1)
            ORDER BY latest.scanned_at DESC
            LIMIT $2",
        )
        .bind(grade_filter)
        .bind(limit)
        .fetch_all(&self.pool)
        .await?;
        Ok(rows)
    }

    async fn update_target_outreach(
        &self,
        target_id: Uuid,
        input: UpdateTargetOutreachInput,
    ) -> Result<Option<Target>, RepoError> {
        let row = sqlx::query_as::<_, Target>(
            "UPDATE targets SET
                enrichment_status = COALESCE($2, enrichment_status),
                contact_email = COALESCE($3, contact_email),
                contact_name = COALESCE($4, contact_name),
                contact_title = COALESCE($5, contact_title),
                sequencer_status = COALESCE($6, sequencer_status),
                updated_at = NOW()
             WHERE id = $1
             RETURNING *",
        )
        .bind(target_id)
        .bind(input.enrichment_status)
        .bind(input.contact_email)
        .bind(input.contact_name)
        .bind(input.contact_title)
        .bind(input.sequencer_status)
        .fetch_optional(&self.pool)
        .await?;
        Ok(row)
    }

    async fn list_agent_events(&self, limit: i64) -> Result<Vec<AgentEvent>, RepoError> {
        let rows = sqlx::query_as::<_, AgentEvent>(
            "SELECT * FROM agent_events ORDER BY created_at DESC LIMIT $1",
        )
        .bind(limit)
        .fetch_all(&self.pool)
        .await?;
        Ok(rows)
    }

    async fn insert_agent_event(&self, event: NewAgentEvent) -> Result<AgentEvent, RepoError> {
        let row = sqlx::query_as::<_, AgentEvent>(
            "INSERT INTO agent_events (agent_name, severity, event_type, message, metadata) VALUES ($1, $2, $3, $4, $5) RETURNING *",
        )
        .bind(event.agent_name)
        .bind(event.severity)
        .bind(event.event_type)
        .bind(event.message)
        .bind(event.metadata)
        .fetch_one(&self.pool)
        .await?;
        Ok(row)
    }

    async fn list_customer_domains(
        &self,
        customer_id: Uuid,
    ) -> Result<Vec<PortalDomainSummary>, RepoError> {
        let rows = sqlx::query_as::<_, PortalDomainSummary>(
            "SELECT
                m.id AS monitored_id,
                t.id AS target_id,
                t.domain,
                t.canonical_url,
                m.active,
                m.cadence_days,
                m.last_checked_at,
                m.next_check_at,
                s.grade AS latest_grade,
                s.report_token AS latest_report_token
             FROM monitored_domains m
             JOIN targets t ON t.id = m.target_id
             LEFT JOIN scans s ON s.id = m.last_scan_id
             WHERE m.customer_id = $1
             ORDER BY m.created_at DESC",
        )
        .bind(customer_id)
        .fetch_all(&self.pool)
        .await?;
        Ok(rows)
    }

    async fn count_customer_domains(&self, customer_id: Uuid) -> Result<i64, RepoError> {
        let count: i64 = sqlx::query_scalar(
            "SELECT COUNT(*) FROM monitored_domains WHERE customer_id = $1 AND active = TRUE",
        )
        .bind(customer_id)
        .fetch_one(&self.pool)
        .await?;
        Ok(count)
    }

    async fn get_customer_domain_by_id(
        &self,
        customer_id: Uuid,
        monitored_id: Uuid,
    ) -> Result<Option<MonitoredDomain>, RepoError> {
        let row = sqlx::query_as::<_, MonitoredDomain>(
            "SELECT * FROM monitored_domains WHERE id = $1 AND customer_id = $2",
        )
        .bind(monitored_id)
        .bind(customer_id)
        .fetch_optional(&self.pool)
        .await?;
        Ok(row)
    }

    async fn upsert_agent_run(&self, input: AgentHeartbeatInput) -> Result<AgentRun, RepoError> {
        let progress = input.progress_pct.clamp(0, 100);
        let row = sqlx::query_as::<_, AgentRun>(
            "INSERT INTO agent_runs (
                agent_name, agent_kind, status, current_task, current_step,
                progress_pct, repo_or_domain, session_id, metrics_json, error_message,
                last_heartbeat_at, completed_at
             )
             VALUES (
                $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, NOW(),
                CASE WHEN $3 IN ('completed', 'failed') THEN NOW() ELSE NULL END
             )
             ON CONFLICT (session_id) DO UPDATE SET
                agent_name = EXCLUDED.agent_name,
                agent_kind = EXCLUDED.agent_kind,
                status = EXCLUDED.status,
                current_task = EXCLUDED.current_task,
                current_step = EXCLUDED.current_step,
                progress_pct = EXCLUDED.progress_pct,
                repo_or_domain = EXCLUDED.repo_or_domain,
                metrics_json = EXCLUDED.metrics_json,
                error_message = EXCLUDED.error_message,
                last_heartbeat_at = NOW(),
                completed_at = CASE
                    WHEN EXCLUDED.status IN ('completed', 'failed') THEN NOW()
                    ELSE agent_runs.completed_at
                END
             RETURNING *",
        )
        .bind(input.agent_name)
        .bind(input.agent_kind)
        .bind(input.status)
        .bind(input.current_task)
        .bind(input.current_step)
        .bind(progress)
        .bind(input.repo_or_domain)
        .bind(input.session_id)
        .bind(input.metrics_json)
        .bind(input.error_message)
        .fetch_one(&self.pool)
        .await?;
        Ok(row)
    }

    async fn list_agent_runs(
        &self,
        kind_filter: Option<&str>,
        limit: i64,
    ) -> Result<Vec<AgentRun>, RepoError> {
        let rows = match kind_filter {
            Some(kind) => {
                sqlx::query_as::<_, AgentRun>(
                    "SELECT * FROM agent_runs WHERE agent_kind = $1 ORDER BY last_heartbeat_at DESC LIMIT $2",
                )
                .bind(kind)
                .bind(limit)
                .fetch_all(&self.pool)
                .await?
            }
            None => {
                sqlx::query_as::<_, AgentRun>(
                    "SELECT * FROM agent_runs ORDER BY last_heartbeat_at DESC LIMIT $1",
                )
                .bind(limit)
                .fetch_all(&self.pool)
                .await?
            }
        };
        Ok(rows)
    }

    async fn upsert_agent_control(
        &self,
        agent_name: &str,
        paused: Option<bool>,
        reset_bounce_breaker: Option<bool>,
        updated_by: &str,
    ) -> Result<AgentControl, RepoError> {
        let reset_flag = reset_bounce_breaker == Some(true);
        let row = sqlx::query_as::<_, AgentControl>(
            "INSERT INTO agent_controls (agent_name, paused, bounce_breaker_tripped, updated_at, updated_by)
             VALUES ($1, COALESCE($2, FALSE), FALSE, NOW(), $4)
             ON CONFLICT (agent_name) DO UPDATE SET
                paused = COALESCE($2, agent_controls.paused),
                bounce_breaker_tripped = CASE WHEN $3 THEN FALSE ELSE agent_controls.bounce_breaker_tripped END,
                updated_at = NOW(),
                updated_by = $4
             RETURNING *",
        )
        .bind(agent_name)
        .bind(paused)
        .bind(reset_flag)
        .bind(updated_by)
        .fetch_one(&self.pool)
        .await?;
        Ok(row)
    }

    async fn list_agent_controls(&self) -> Result<Vec<AgentControl>, RepoError> {
        let rows = sqlx::query_as::<_, AgentControl>(
            "SELECT * FROM agent_controls ORDER BY agent_name ASC",
        )
        .fetch_all(&self.pool)
        .await?;
        Ok(rows)
    }

    async fn insert_revenue_entry(
        &self,
        entry: NewRevenueEntry,
    ) -> Result<Option<RevenueLedgerEntry>, RepoError> {
        let row = sqlx::query_as::<_, RevenueLedgerEntry>(
            "INSERT INTO revenue_ledger (
                stripe_event_id, stripe_object_id, customer_email, plan_tier,
                event_kind, amount_cents, currency, metadata
             )
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
             ON CONFLICT (stripe_event_id) DO NOTHING
             RETURNING *",
        )
        .bind(entry.stripe_event_id)
        .bind(entry.stripe_object_id)
        .bind(entry.customer_email)
        .bind(entry.plan_tier)
        .bind(entry.event_kind)
        .bind(entry.amount_cents)
        .bind(entry.currency)
        .bind(entry.metadata)
        .fetch_optional(&self.pool)
        .await?;
        Ok(row)
    }

    async fn list_revenue_entries(&self, limit: i64) -> Result<Vec<RevenueLedgerEntry>, RepoError> {
        let rows = sqlx::query_as::<_, RevenueLedgerEntry>(
            "SELECT * FROM revenue_ledger ORDER BY occurred_at DESC LIMIT $1",
        )
        .bind(limit)
        .fetch_all(&self.pool)
        .await?;
        Ok(rows)
    }

    async fn compute_revenue_summary(&self) -> Result<RevenueDashboardSummary, RepoError> {
        #[derive(sqlx::FromRow)]
        struct LedgerAgg {
            mrr_cents: i64,
            setup_497_cents: i64,
            setup_497_count: i64,
            monitor_249_count: i64,
            agency_499_count: i64,
            refunds_cents: i64,
            failed_payments_count: i64,
        }

        let agg = sqlx::query_as::<_, LedgerAgg>(
            "SELECT
                COALESCE(SUM(CASE WHEN event_kind IN ('monitor_249', 'agency_499') THEN amount_cents ELSE 0 END), 0)::BIGINT AS mrr_cents,
                COALESCE(SUM(CASE WHEN event_kind = 'setup_497' THEN amount_cents ELSE 0 END), 0)::BIGINT AS setup_497_cents,
                COUNT(*) FILTER (WHERE event_kind = 'setup_497')::BIGINT AS setup_497_count,
                COUNT(*) FILTER (WHERE event_kind = 'monitor_249')::BIGINT AS monitor_249_count,
                COUNT(*) FILTER (WHERE event_kind = 'agency_499')::BIGINT AS agency_499_count,
                COALESCE(SUM(CASE WHEN event_kind = 'refund' THEN ABS(amount_cents) ELSE 0 END), 0)::BIGINT AS refunds_cents,
                COUNT(*) FILTER (WHERE event_kind = 'failed_payment')::BIGINT AS failed_payments_count
             FROM revenue_ledger",
        )
        .fetch_one(&self.pool)
        .await?;

        let trial_count: i64 = sqlx::query_scalar(
            "SELECT COUNT(*)::BIGINT FROM customers
             WHERE plan_tier = 'single_setup_497'
               AND subscription_status = 'active'
               AND trial_ends_at IS NOT NULL",
        )
        .fetch_one(&self.pool)
        .await?;

        Ok(RevenueDashboardSummary {
            mrr_cents: agg.mrr_cents,
            setup_497_cents: agg.setup_497_cents,
            setup_497_count: agg.setup_497_count,
            monitor_249_count: agg.monitor_249_count,
            agency_499_count: agg.agency_499_count,
            day31_trial_pipeline_cents: trial_count * 24_900,
            refunds_cents: agg.refunds_cents,
            failed_payments_count: agg.failed_payments_count,
            net_cash_cents: agg.setup_497_cents + agg.mrr_cents - agg.refunds_cents,
        })
    }
}

#[derive(Default)]
struct MemoryStore {
    targets: HashMap<Uuid, Target>,
    customers: HashMap<Uuid, Customer>,
    scans: HashMap<Uuid, Scan>,
    scan_jobs: Vec<ScanJob>,
    monitored: HashMap<Uuid, MonitoredDomain>,
    webhook_events: HashSet<String>,
    agent_events: Vec<AgentEvent>,
    agent_runs: HashMap<String, AgentRun>,
    agent_controls: HashMap<String, AgentControl>,
    revenue_ledger: Vec<RevenueLedgerEntry>,
}

fn summarize_revenue_entries(
    entries: &[RevenueLedgerEntry],
    trial_count: i64,
) -> RevenueDashboardSummary {
    let mut summary = RevenueDashboardSummary {
        day31_trial_pipeline_cents: trial_count * 24_900,
        ..Default::default()
    };
    for e in entries {
        match e.event_kind.as_str() {
            "setup_497" => {
                summary.setup_497_cents += e.amount_cents;
                summary.setup_497_count += 1;
            }
            "monitor_249" => {
                summary.mrr_cents += e.amount_cents;
                summary.monitor_249_count += 1;
            }
            "agency_499" => {
                summary.mrr_cents += e.amount_cents;
                summary.agency_499_count += 1;
            }
            "refund" => {
                summary.refunds_cents += e.amount_cents.abs();
            }
            "failed_payment" => {
                summary.failed_payments_count += 1;
            }
            _ => {}
        }
    }
    summary.net_cash_cents = summary.setup_497_cents + summary.mrr_cents - summary.refunds_cents;
    summary
}

#[derive(Clone, Default)]
pub struct InMemorySignalRepo {
    store: Arc<RwLock<MemoryStore>>,
}

impl InMemorySignalRepo {
    pub fn new() -> Self {
        Self::default()
    }
}

#[async_trait]
impl SignalRepo for InMemorySignalRepo {
    async fn claim_next_scan_job(&self, worker_id: &str) -> Result<Option<ScanJob>, RepoError> {
        let mut guard = self.store.write().await;
        let now = Utc::now();
        let mut best_idx: Option<usize> = None;
        for (idx, job) in guard.scan_jobs.iter().enumerate() {
            if job.status == "queued" && job.run_after <= now {
                let replace = best_idx
                    .map(|b| job.priority > guard.scan_jobs[b].priority)
                    .unwrap_or(true);
                if replace {
                    best_idx = Some(idx);
                }
            }
        }
        let Some(idx) = best_idx else {
            return Ok(None);
        };
        let job = &mut guard.scan_jobs[idx];
        job.status = "running".to_string();
        job.attempts += 1;
        job.worker_id = Some(worker_id.to_string());
        job.locked_at = Some(now);
        Ok(Some(job.clone()))
    }

    async fn complete_scan_job(
        &self,
        job_id: Uuid,
        result_scan_id: Uuid,
    ) -> Result<(), RepoError> {
        let mut guard = self.store.write().await;
        if let Some(job) = guard.scan_jobs.iter_mut().find(|j| j.id == job_id) {
            job.status = "completed".to_string();
            job.completed_at = Some(Utc::now());
            job.result_scan_id = Some(result_scan_id);
        }
        Ok(())
    }

    async fn fail_scan_job(&self, job_id: Uuid, error: &str) -> Result<(), RepoError> {
        let mut guard = self.store.write().await;
        if let Some(job) = guard.scan_jobs.iter_mut().find(|j| j.id == job_id) {
            job.status = if job.attempts >= job.max_attempts {
                "dead".to_string()
            } else {
                "failed".to_string()
            };
            job.last_error = Some(error.to_string());
        }
        Ok(())
    }

    async fn enqueue_scan_job(&self, job: NewScanJob) -> Result<ScanJob, RepoError> {
        let mut guard = self.store.write().await;
        let now = Utc::now();
        let created = ScanJob {
            id: Uuid::new_v4(),
            target_id: job.target_id,
            job_type: job.job_type,
            status: "queued".to_string(),
            priority: job.priority,
            attempts: 0,
            max_attempts: 3,
            health_data_mode: job.health_data_mode,
            parent_scan_id: job.parent_scan_id,
            worker_id: None,
            last_error: None,
            run_after: now,
            locked_at: None,
            completed_at: None,
            result_scan_id: None,
            created_at: now,
        };
        guard.scan_jobs.push(created.clone());
        Ok(created)
    }

    async fn get_target_by_id(&self, id: Uuid) -> Result<Option<Target>, RepoError> {
        Ok(self.store.read().await.targets.get(&id).cloned())
    }

    async fn upsert_target(&self, target: NewTarget) -> Result<Target, RepoError> {
        let mut guard = self.store.write().await;
        if let Some(existing) = guard
            .targets
            .values_mut()
            .find(|t| t.domain.eq_ignore_ascii_case(&target.domain))
        {
            existing.canonical_url = target.canonical_url;
            existing.updated_at = Utc::now();
            return Ok(existing.clone());
        }
        let now = Utc::now();
        let pci = target
            .platform
            .as_deref()
            .is_some_and(pci_scope_for_platform);
        let created = Target {
            id: Uuid::new_v4(),
            domain: target.domain,
            canonical_url: target.canonical_url,
            vertical: target.vertical,
            platform: target.platform,
            cmp_vendor: None,
            pci_merchant_managed: pci,
            spf_record: None,
            dmarc_record: None,
            email_posture: "unknown".to_string(),
            estimated_revenue_band: None,
            source: target.source,
            enrichment_status: "pending".to_string(),
            contact_email: None,
            contact_name: None,
            contact_title: None,
            sequencer_status: "unsent".to_string(),
            created_at: now,
            updated_at: now,
        };
        guard.targets.insert(created.id, created.clone());
        Ok(created)
    }

    async fn update_target_dns(
        &self,
        target_id: Uuid,
        spf: Option<&str>,
        dmarc: Option<&str>,
        posture: &str,
    ) -> Result<(), RepoError> {
        let mut guard = self.store.write().await;
        if let Some(t) = guard.targets.get_mut(&target_id) {
            t.spf_record = spf.map(str::to_string);
            t.dmarc_record = dmarc.map(str::to_string);
            t.email_posture = posture.to_string();
            t.updated_at = Utc::now();
        }
        Ok(())
    }

    async fn insert_scan(&self, scan: NewScan) -> Result<Scan, RepoError> {
        let mut guard = self.store.write().await;
        let created = Scan {
            id: Uuid::new_v4(),
            target_id: scan.target_id,
            report_token: scan.report_token,
            scan_kind: scan.scan_kind,
            parent_scan_id: scan.parent_scan_id,
            grade: scan.grade,
            unlocked: scan.unlocked,
            customer_id: scan.customer_id,
            platform: scan.platform,
            pci_merchant_managed: scan.pci_merchant_managed,
            cmp_vendor: scan.cmp_vendor,
            opt_out_clicked: scan.opt_out_clicked,
            gpc_sent: scan.gpc_sent,
            pre_consent_tracker_count: scan.pre_consent_tracker_count,
            post_optout_tracker_count: scan.post_optout_tracker_count,
            pci_script_count: scan.pci_script_count,
            missing_sri_count: scan.missing_sri_count,
            csp_present: scan.csp_present,
            mobile_cart_redirect_ok: scan.mobile_cart_redirect_ok,
            health_rules_triggered: scan.health_rules_triggered,
            observed_summary: scan.observed_summary,
            evidence_json: scan.evidence_json,
            before_screenshot_key: scan.before_screenshot_key,
            after_screenshot_key: scan.after_screenshot_key,
            fix_pack_pdf_key: None,
            pci_csv_key: None,
            proof_of_fix_pdf_key: None,
            scanned_at: Utc::now(),
        };
        guard.scans.insert(created.id, created.clone());
        Ok(created)
    }

    async fn get_scan_by_token(&self, token: &str) -> Result<Option<ScanWithTarget>, RepoError> {
        let guard = self.store.read().await;
        let Some(scan) = guard.scans.values().find(|s| s.report_token == token).cloned() else {
            return Ok(None);
        };
        let target = guard
            .targets
            .get(&scan.target_id)
            .cloned()
            .ok_or_else(|| RepoError::NotFound("target".to_string()))?;
        Ok(Some(ScanWithTarget { scan, target }))
    }

    async fn get_scan_by_id(&self, id: Uuid) -> Result<Option<Scan>, RepoError> {
        Ok(self.store.read().await.scans.get(&id).cloned())
    }

    async fn unlock_scan(
        &self,
        token: &str,
        customer_id: Uuid,
        fix_pack_key: Option<&str>,
        pci_csv_key: Option<&str>,
    ) -> Result<Option<Scan>, RepoError> {
        let mut guard = self.store.write().await;
        let Some(scan) = guard.scans.values_mut().find(|s| s.report_token == token) else {
            return Ok(None);
        };
        scan.unlocked = true;
        scan.customer_id = Some(customer_id);
        if let Some(k) = fix_pack_key {
            scan.fix_pack_pdf_key = Some(k.to_string());
        }
        if let Some(k) = pci_csv_key {
            scan.pci_csv_key = Some(k.to_string());
        }
        Ok(Some(scan.clone()))
    }

    async fn update_scan_proof_of_fix(
        &self,
        scan_id: Uuid,
        proof_key: &str,
    ) -> Result<(), RepoError> {
        let mut guard = self.store.write().await;
        if let Some(scan) = guard.scans.get_mut(&scan_id) {
            scan.proof_of_fix_pdf_key = Some(proof_key.to_string());
        }
        Ok(())
    }

    async fn upsert_customer(&self, customer: NewCustomer) -> Result<Customer, RepoError> {
        let mut guard = self.store.write().await;
        if let Some(existing) = guard
            .customers
            .values_mut()
            .find(|c| c.email.eq_ignore_ascii_case(&customer.email))
        {
            existing.plan_tier = customer.plan_tier;
            existing.subscription_status = customer.subscription_status;
            existing.max_domains = customer.max_domains;
            existing.stripe_customer_id = customer.stripe_customer_id.or(existing.stripe_customer_id.clone());
            existing.stripe_subscription_id = customer.stripe_subscription_id.or(existing.stripe_subscription_id.clone());
            existing.trial_ends_at = customer.trial_ends_at.or(existing.trial_ends_at);
            existing.updated_at = Utc::now();
            return Ok(existing.clone());
        }
        let now = Utc::now();
        let created = Customer {
            id: Uuid::new_v4(),
            email: customer.email,
            company_name: customer.company_name,
            stripe_customer_id: customer.stripe_customer_id,
            stripe_subscription_id: customer.stripe_subscription_id,
            plan_tier: customer.plan_tier,
            subscription_status: customer.subscription_status,
            portal_api_token: customer.portal_api_token,
            max_domains: customer.max_domains,
            trial_ends_at: customer.trial_ends_at,
            created_at: now,
            updated_at: now,
        };
        guard.customers.insert(created.id, created.clone());
        Ok(created)
    }

    async fn get_customer_by_portal_token(
        &self,
        token: &str,
    ) -> Result<Option<Customer>, RepoError> {
        Ok(self
            .store
            .read()
            .await
            .customers
            .values()
            .find(|c| c.portal_api_token == token)
            .cloned())
    }

    async fn get_customer_by_id(&self, id: Uuid) -> Result<Option<Customer>, RepoError> {
        Ok(self.store.read().await.customers.get(&id).cloned())
    }

    async fn record_webhook_event(
        &self,
        _provider: &str,
        event_id: &str,
        _event_type: &str,
        _payload: serde_json::Value,
    ) -> Result<bool, RepoError> {
        let mut guard = self.store.write().await;
        Ok(guard.webhook_events.insert(event_id.to_string()))
    }

    async fn enroll_monitored_domain(
        &self,
        customer_id: Uuid,
        target_id: Uuid,
        last_scan_id: Option<Uuid>,
        alert_email: Option<&str>,
    ) -> Result<MonitoredDomain, RepoError> {
        let mut guard = self.store.write().await;
        if let Some(existing) = guard
            .monitored
            .values_mut()
            .find(|m| m.customer_id == customer_id && m.target_id == target_id)
        {
            existing.active = true;
            if last_scan_id.is_some() {
                existing.last_scan_id = last_scan_id;
            }
            return Ok(existing.clone());
        }
        let now = Utc::now();
        let created = MonitoredDomain {
            id: Uuid::new_v4(),
            customer_id,
            target_id,
            active: true,
            cadence_days: 7,
            last_scan_id,
            last_checked_at: None,
            next_check_at: now + Duration::days(7),
            regression_alert_email: alert_email.map(str::to_string),
            created_at: now,
        };
        guard.monitored.insert(created.id, created.clone());
        Ok(created)
    }

    async fn list_due_monitored_domains(
        &self,
        now: DateTime<Utc>,
        limit: i64,
    ) -> Result<Vec<DueMonitoredDomain>, RepoError> {
        let guard = self.store.read().await;
        let mut out = Vec::new();
        for m in guard.monitored.values() {
            if m.active && m.next_check_at <= now {
                if let (Some(t), Some(c)) = (guard.targets.get(&m.target_id), guard.customers.get(&m.customer_id)) {
                    out.push(DueMonitoredDomain {
                        monitored: m.clone(),
                        target: t.clone(),
                        customer: c.clone(),
                    });
                }
            }
            if out.len() as i64 >= limit {
                break;
            }
        }
        Ok(out)
    }

    async fn list_active_monitored_domains(&self) -> Result<Vec<DueMonitoredDomain>, RepoError> {
        self.list_due_monitored_domains(Utc::now() + Duration::days(36500), 500)
            .await
    }

    async fn mark_monitored_domain_checked(
        &self,
        id: Uuid,
        last_scan_id: Uuid,
        next_check_at: DateTime<Utc>,
    ) -> Result<(), RepoError> {
        let mut guard = self.store.write().await;
        if let Some(m) = guard.monitored.get_mut(&id) {
            m.last_scan_id = Some(last_scan_id);
            m.last_checked_at = Some(Utc::now());
            m.next_check_at = next_check_at;
        }
        Ok(())
    }

    async fn get_ops_overview(&self) -> Result<OpsOverview, RepoError> {
        let guard = self.store.read().await;
        Ok(OpsOverview {
            total_targets: guard.targets.len() as i64,
            grade_a_scans: guard.scans.values().filter(|s| s.grade == "A").count() as i64,
            grade_b_scans: guard.scans.values().filter(|s| s.grade == "B").count() as i64,
            clean_scans: guard.scans.values().filter(|s| s.grade == "Clean").count() as i64,
            queued_jobs: guard.scan_jobs.iter().filter(|j| j.status == "queued").count() as i64,
            active_customers: guard
                .customers
                .values()
                .filter(|c| c.subscription_status == "active")
                .count() as i64,
            monitored_domains: guard.monitored.values().filter(|m| m.active).count() as i64,
        })
    }

    async fn list_ops_targets(&self, limit: i64) -> Result<Vec<Target>, RepoError> {
        let guard = self.store.read().await;
        Ok(guard.targets.values().take(limit as usize).cloned().collect())
    }

    async fn list_ops_leads(
        &self,
        grade_filter: Option<&str>,
        limit: i64,
    ) -> Result<Vec<OpsLeadRow>, RepoError> {
        let guard = self.store.read().await;
        let mut latest_by_target: HashMap<Uuid, &Scan> = HashMap::new();
        for scan in guard.scans.values() {
            latest_by_target
                .entry(scan.target_id)
                .and_modify(|curr| {
                    if scan.scanned_at > curr.scanned_at {
                        *curr = scan;
                    }
                })
                .or_insert(scan);
        }
        let mut pairs: Vec<(&Target, &Scan)> = latest_by_target
            .into_iter()
            .filter_map(|(tid, scan)| {
                if grade_filter.is_some_and(|g| scan.grade != g) {
                    return None;
                }
                guard.targets.get(&tid).map(|t| (t, scan))
            })
            .collect();
        pairs.sort_by_key(|(_, s)| std::cmp::Reverse(s.scanned_at));
        pairs.truncate(limit.max(0) as usize);
        Ok(pairs
            .into_iter()
            .map(|(t, s)| OpsLeadRow {
                target_id: t.id,
                domain: t.domain.clone(),
                vertical: t.vertical.clone(),
                grade: s.grade.clone(),
                platform: s.platform.clone(),
                pci_merchant_managed: s.pci_merchant_managed,
                pre_consent_tracker_count: s.pre_consent_tracker_count,
                post_optout_tracker_count: s.post_optout_tracker_count,
                pci_script_count: s.pci_script_count,
                missing_sri_count: s.missing_sri_count,
                observed_summary: s.observed_summary.clone(),
                report_token: s.report_token.clone(),
                enrichment_status: t.enrichment_status.clone(),
                contact_email: t.contact_email.clone(),
                contact_name: t.contact_name.clone(),
                contact_title: t.contact_title.clone(),
                sequencer_status: t.sequencer_status.clone(),
            })
            .collect())
    }

    async fn update_target_outreach(
        &self,
        target_id: Uuid,
        input: UpdateTargetOutreachInput,
    ) -> Result<Option<Target>, RepoError> {
        let mut guard = self.store.write().await;
        let Some(target) = guard.targets.get_mut(&target_id) else {
            return Ok(None);
        };
        if let Some(v) = input.enrichment_status {
            target.enrichment_status = v;
        }
        if let Some(v) = input.contact_email {
            target.contact_email = Some(v);
        }
        if let Some(v) = input.contact_name {
            target.contact_name = Some(v);
        }
        if let Some(v) = input.contact_title {
            target.contact_title = Some(v);
        }
        if let Some(v) = input.sequencer_status {
            target.sequencer_status = v;
        }
        target.updated_at = Utc::now();
        Ok(Some(target.clone()))
    }

    async fn list_agent_events(&self, limit: i64) -> Result<Vec<AgentEvent>, RepoError> {
        let guard = self.store.read().await;
        Ok(guard
            .agent_events
            .iter()
            .rev()
            .take(limit as usize)
            .cloned()
            .collect())
    }

    async fn insert_agent_event(&self, event: NewAgentEvent) -> Result<AgentEvent, RepoError> {
        let mut guard = self.store.write().await;
        let created = AgentEvent {
            id: Uuid::new_v4(),
            agent_name: event.agent_name,
            severity: event.severity,
            event_type: event.event_type,
            message: event.message,
            metadata: event.metadata,
            created_at: Utc::now(),
        };
        guard.agent_events.push(created.clone());
        Ok(created)
    }

    async fn list_customer_domains(
        &self,
        customer_id: Uuid,
    ) -> Result<Vec<PortalDomainSummary>, RepoError> {
        let guard = self.store.read().await;
        let mut out = Vec::new();
        for m in guard.monitored.values().filter(|m| m.customer_id == customer_id) {
            if let Some(t) = guard.targets.get(&m.target_id) {
                let last_scan = m.last_scan_id.and_then(|id| guard.scans.get(&id));
                out.push(PortalDomainSummary {
                    monitored_id: m.id,
                    target_id: t.id,
                    domain: t.domain.clone(),
                    canonical_url: t.canonical_url.clone(),
                    active: m.active,
                    cadence_days: m.cadence_days,
                    last_checked_at: m.last_checked_at,
                    next_check_at: m.next_check_at,
                    latest_grade: last_scan.map(|s| s.grade.clone()),
                    latest_report_token: last_scan.map(|s| s.report_token.clone()),
                });
            }
        }
        Ok(out)
    }

    async fn count_customer_domains(&self, customer_id: Uuid) -> Result<i64, RepoError> {
        let guard = self.store.read().await;
        Ok(guard
            .monitored
            .values()
            .filter(|m| m.customer_id == customer_id && m.active)
            .count() as i64)
    }

    async fn get_customer_domain_by_id(
        &self,
        customer_id: Uuid,
        monitored_id: Uuid,
    ) -> Result<Option<MonitoredDomain>, RepoError> {
        Ok(self
            .store
            .read()
            .await
            .monitored
            .get(&monitored_id)
            .filter(|m| m.customer_id == customer_id)
            .cloned())
    }

    async fn upsert_agent_run(&self, input: AgentHeartbeatInput) -> Result<AgentRun, RepoError> {
        let mut guard = self.store.write().await;
        let now = Utc::now();
        let progress = input.progress_pct.clamp(0, 100);
        let is_terminal = matches!(input.status.as_str(), "completed" | "failed");
        if let Some(existing) = guard.agent_runs.get_mut(&input.session_id) {
            existing.agent_name = input.agent_name;
            existing.agent_kind = input.agent_kind;
            existing.status = input.status;
            existing.current_task = input.current_task;
            existing.current_step = input.current_step;
            existing.progress_pct = progress;
            existing.repo_or_domain = input.repo_or_domain;
            existing.metrics_json = input.metrics_json;
            existing.error_message = input.error_message;
            existing.last_heartbeat_at = now;
            if is_terminal {
                existing.completed_at = Some(now);
            }
            return Ok(existing.clone());
        }
        let created = AgentRun {
            id: Uuid::new_v4(),
            agent_name: input.agent_name,
            agent_kind: input.agent_kind,
            status: input.status,
            current_task: input.current_task,
            current_step: input.current_step,
            progress_pct: progress,
            repo_or_domain: input.repo_or_domain,
            session_id: input.session_id.clone(),
            started_at: now,
            last_heartbeat_at: now,
            completed_at: if is_terminal { Some(now) } else { None },
            metrics_json: input.metrics_json,
            error_message: input.error_message,
        };
        guard.agent_runs.insert(input.session_id, created.clone());
        Ok(created)
    }

    async fn list_agent_runs(
        &self,
        kind_filter: Option<&str>,
        limit: i64,
    ) -> Result<Vec<AgentRun>, RepoError> {
        let guard = self.store.read().await;
        let mut runs: Vec<AgentRun> = guard
            .agent_runs
            .values()
            .filter(|r| kind_filter.is_none_or(|k| r.agent_kind == k))
            .cloned()
            .collect();
        runs.sort_by_key(|a| std::cmp::Reverse(a.last_heartbeat_at));
        runs.truncate(limit.max(0) as usize);
        Ok(runs)
    }

    async fn upsert_agent_control(
        &self,
        agent_name: &str,
        paused: Option<bool>,
        reset_bounce_breaker: Option<bool>,
        updated_by: &str,
    ) -> Result<AgentControl, RepoError> {
        let mut guard = self.store.write().await;
        let now = Utc::now();
        let entry = guard
            .agent_controls
            .entry(agent_name.to_string())
            .or_insert_with(|| AgentControl {
                agent_name: agent_name.to_string(),
                paused: false,
                bounce_breaker_tripped: false,
                updated_at: now,
                updated_by: updated_by.to_string(),
            });
        if let Some(p) = paused {
            entry.paused = p;
        }
        if reset_bounce_breaker == Some(true) {
            entry.bounce_breaker_tripped = false;
        }
        entry.updated_at = now;
        entry.updated_by = updated_by.to_string();
        Ok(entry.clone())
    }

    async fn list_agent_controls(&self) -> Result<Vec<AgentControl>, RepoError> {
        let guard = self.store.read().await;
        let mut out: Vec<AgentControl> = guard.agent_controls.values().cloned().collect();
        out.sort_by(|a, b| a.agent_name.cmp(&b.agent_name));
        Ok(out)
    }

    async fn insert_revenue_entry(
        &self,
        entry: NewRevenueEntry,
    ) -> Result<Option<RevenueLedgerEntry>, RepoError> {
        let mut guard = self.store.write().await;
        if let Some(ref eid) = entry.stripe_event_id {
            if guard
                .revenue_ledger
                .iter()
                .any(|e| e.stripe_event_id.as_deref() == Some(eid.as_str()))
            {
                return Ok(None);
            }
        }
        let created = RevenueLedgerEntry {
            id: Uuid::new_v4(),
            stripe_event_id: entry.stripe_event_id,
            stripe_object_id: entry.stripe_object_id,
            customer_email: entry.customer_email,
            plan_tier: entry.plan_tier,
            event_kind: entry.event_kind,
            amount_cents: entry.amount_cents,
            currency: entry.currency,
            occurred_at: Utc::now(),
            metadata: entry.metadata,
        };
        guard.revenue_ledger.push(created.clone());
        Ok(Some(created))
    }

    async fn list_revenue_entries(&self, limit: i64) -> Result<Vec<RevenueLedgerEntry>, RepoError> {
        let guard = self.store.read().await;
        let mut out = guard.revenue_ledger.clone();
        out.sort_by_key(|a| std::cmp::Reverse(a.occurred_at));
        out.truncate(limit.max(0) as usize);
        Ok(out)
    }

    async fn compute_revenue_summary(&self) -> Result<RevenueDashboardSummary, RepoError> {
        let guard = self.store.read().await;
        let trial_count = guard
            .customers
            .values()
            .filter(|c| {
                c.plan_tier == "single_setup_497"
                    && c.subscription_status == "active"
                    && c.trial_ends_at.is_some()
            })
            .count() as i64;
        Ok(summarize_revenue_entries(&guard.revenue_ledger, trial_count))
    }
}
