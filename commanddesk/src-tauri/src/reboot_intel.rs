use std::collections::HashMap;
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

use axum::http::StatusCode;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use crate::reboot_ops::{load_supabase_config, SupabaseConfig};

static INTEL_CACHE: OnceLock<Mutex<Option<(Instant, RebootIntelPayload)>>> = OnceLock::new();
static FALLBACK_RULES: OnceLock<Mutex<HashMap<String, bool>>> = OnceLock::new();

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct IntelLesson {
    pub id: String,
    pub client_key: String,
    pub scope: String,
    pub lesson: String,
    pub decision_it_changes: String,
    pub outcome: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct IntelResearchJob {
    pub id: String,
    pub client_key: String,
    pub kind: String,
    pub status: String,
    pub due_at: String,
    pub gaps: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct IntelHypothesis {
    pub id: String,
    pub client_key: String,
    pub niche: String,
    pub statement: String,
    pub caveat: String,
    pub strength: String,
    pub status: String,
    pub observed_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NotificationRule {
    pub trigger_key: String,
    pub seat: String,
    pub name: String,
    pub level: String,
    pub frequency: String,
    pub enabled: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RebootIntelPayload {
    pub mode: String,
    pub working_lessons: Vec<IntelLesson>,
    pub not_working_lessons: Vec<IntelLesson>,
    pub research_jobs: Vec<IntelResearchJob>,
    pub hypotheses: Vec<IntelHypothesis>,
    pub notification_rules: Vec<NotificationRule>,
}

pub fn invalidate_intel_cache() {
    if let Some(lock) = INTEL_CACHE.get() {
        if let Ok(mut guard) = lock.lock() {
            *guard = None;
        }
    }
}

fn force_fallback() -> bool {
    std::env::var("COMMANDDESK_REBOOT_FORCE_FALLBACK").ok().as_deref() == Some("1")
}

fn cache_get() -> Option<RebootIntelPayload> {
    if force_fallback() {
        return None;
    }
    let lock = INTEL_CACHE.get_or_init(|| Mutex::new(None));
    let guard = lock.lock().ok()?;
    let (ts, payload) = guard.as_ref()?;
    if ts.elapsed() > Duration::from_secs(60) {
        return None;
    }
    Some(payload.clone())
}

fn cache_set(payload: &RebootIntelPayload) {
    if force_fallback() {
        return;
    }
    let lock = INTEL_CACHE.get_or_init(|| Mutex::new(None));
    if let Ok(mut guard) = lock.lock() {
        *guard = Some((Instant::now(), payload.clone()));
    }
}

pub fn is_not_working_lesson(outcome: &str, lesson: &str) -> bool {
    let lower_out = outcome.to_lowercase();
    if ["negative", "fail", "wasted", "drop", "not"]
        .iter()
        .any(|needle| lower_out.contains(needle))
    {
        return true;
    }
    let lower_lesson = lesson.to_lowercase();
    [
        "stays off",
        "forces poor",
        "does not",
        "never ",
        "no max cpc",
        "avoid",
        "master negative",
        "wasted",
        "lose clicks",
        "loses",
        "broken",
        "pitfall",
    ]
    .iter()
    .any(|needle| lower_lesson.contains(needle))
}

fn str_field(row: &Value, key: &str) -> String {
    match row.get(key) {
        Some(Value::String(s)) => s.clone(),
        Some(Value::Number(n)) => n.to_string(),
        Some(Value::Bool(b)) => b.to_string(),
        Some(Value::Array(arr)) => arr
            .iter()
            .filter_map(|v| v.as_str())
            .collect::<Vec<_>>()
            .join(", "),
        _ => String::new(),
    }
}

fn parse_lessons(rows: Vec<Value>) -> (Vec<IntelLesson>, Vec<IntelLesson>) {
    let mut working = Vec::new();
    let mut not_working = Vec::new();
    for row in rows {
        let outcome = str_field(&row, "outcome");
        let lesson = str_field(&row, "lesson");
        let not_working_flag = is_not_working_lesson(&outcome, &lesson);
        let item = IntelLesson {
            id: str_field(&row, "id"),
            client_key: str_field(&row, "client_key"),
            scope: str_field(&row, "scope"),
            lesson,
            decision_it_changes: str_field(&row, "decision_it_changes"),
            outcome,
            created_at: str_field(&row, "created_at"),
        };
        if not_working_flag {
            not_working.push(item);
        } else {
            working.push(item);
        }
    }
    (working, not_working)
}

fn parse_research_jobs(rows: Vec<Value>) -> Vec<IntelResearchJob> {
    rows.into_iter()
        .map(|r| IntelResearchJob {
            id: str_field(&r, "id"),
            client_key: str_field(&r, "client_key"),
            kind: str_field(&r, "kind"),
            status: str_field(&r, "status"),
            due_at: str_field(&r, "due_at"),
            gaps: str_field(&r, "gaps"),
            created_at: str_field(&r, "created_at"),
        })
        .collect()
}

fn parse_hypotheses(rows: Vec<Value>) -> Vec<IntelHypothesis> {
    rows.into_iter()
        .map(|r| IntelHypothesis {
            id: str_field(&r, "id"),
            client_key: str_field(&r, "client_key"),
            niche: str_field(&r, "niche"),
            statement: str_field(&r, "statement"),
            caveat: str_field(&r, "caveat"),
            strength: str_field(&r, "strength"),
            status: str_field(&r, "status"),
            observed_at: str_field(&r, "observed_at"),
        })
        .collect()
}

fn parse_rules(rows: Vec<Value>) -> Vec<NotificationRule> {
    rows.into_iter()
        .map(|r| NotificationRule {
            trigger_key: str_field(&r, "trigger_key"),
            seat: str_field(&r, "seat"),
            name: str_field(&r, "name"),
            level: str_field(&r, "level"),
            frequency: str_field(&r, "frequency"),
            enabled: r.get("enabled").and_then(|v| v.as_bool()).unwrap_or(true),
        })
        .collect()
}

async fn pg_get_profile(
    client: &reqwest::Client,
    cfg: &SupabaseConfig,
    profile: &str,
    path: &str,
) -> Option<Vec<Value>> {
    let url = format!("{}{}", cfg.ops_url, path);
    let resp = client
        .get(&url)
        .header("apikey", &cfg.ops_key)
        .header("Authorization", format!("Bearer {}", cfg.ops_key))
        .header("Accept-Profile", profile)
        .send()
        .await
        .ok()?;
    if !resp.status().is_success() {
        return None;
    }
    resp.json::<Vec<Value>>().await.ok()
}

fn fallback_rules_list() -> Vec<NotificationRule> {
    let overrides = FALLBACK_RULES.get_or_init(|| Mutex::new(HashMap::new()));
    let guard = overrides.lock().ok();
    let defaults = [
        ("job_failed", "COO", "Job failure or stale heartbeat", "Blocked", "Real-time", true),
        ("storm_in_market", "COO", "NWS hail storm trigger", "Needs Kendall", "Real-time", true),
        ("budget_change_proposed", "COO", "Budget change proposed", "Needs Kendall", "Real-time", true),
        ("spend_pacing_off", "COO", "Per-client spend pacing off", "Info", "Daily digest", false),
        ("launch_brief_ready_for_approval", "CRO", "Launch brief ready", "Needs Kendall", "Real-time", true),
        ("forecast_updated", "CRO", "Weekly CRO forecast & Google shifts", "Info", "Weekly", true),
    ];
    defaults
        .into_iter()
        .map(|(key, seat, name, level, freq, def_en)| NotificationRule {
            trigger_key: key.to_string(),
            seat: seat.to_string(),
            name: name.to_string(),
            level: level.to_string(),
            frequency: freq.to_string(),
            enabled: guard
                .as_ref()
                .and_then(|m| m.get(key).copied())
                .unwrap_or(def_en),
        })
        .collect()
}

pub fn fallback_payload() -> RebootIntelPayload {
    RebootIntelPayload {
        mode: "local_fallback".to_string(),
        working_lessons: vec![IntelLesson {
            id: "ls-1".to_string(),
            client_key: "sns-roofing".to_string(),
            scope: "google_ads".to_string(),
            lesson: "Exact/Phrase repair + hail replacement intent outperformed broad generic roofing by 2.4x inspection rate.".to_string(),
            decision_it_changes: "Keep broad match paused until offline GCLID conversion volume clears 30/month.".to_string(),
            outcome: "positive".to_string(),
            created_at: "2026-11-28T14:00:00Z".to_string(),
        }],
        not_working_lessons: vec![IntelLesson {
            id: "ls-2".to_string(),
            client_key: "roofing-baseline".to_string(),
            scope: "seo_geo".to_string(),
            lesson: "Generic top-of-funnel blog posts lose clicks to Google AI Overviews unless paired with local GBP + schema proof.".to_string(),
            decision_it_changes: "Shift SEO/GEO SOP toward city+service entities, AI citation blocks, and Google Business Profile velocity.".to_string(),
            outcome: "negative".to_string(),
            created_at: "2026-11-29T10:30:00Z".to_string(),
        }],
        research_jobs: vec![
            IntelResearchJob {
                id: "rj-1".to_string(),
                client_key: "roofing-baseline".to_string(),
                kind: "google_ads_policy_monthly".to_string(),
                status: "completed".to_string(),
                due_at: "2026-12-15".to_string(),
                gaps: "Monitor Google Search AI Mode ad placements & LSA verification shifts".to_string(),
                created_at: "2026-11-25T09:00:00Z".to_string(),
            },
            IntelResearchJob {
                id: "rj-2".to_string(),
                client_key: "roofing-baseline".to_string(),
                kind: "market_weekly".to_string(),
                status: "queued".to_string(),
                due_at: "2026-12-03".to_string(),
                gaps: "Track Google Search AI Overviews zero-click impact on residential roof replacement queries".to_string(),
                created_at: "2026-11-30T08:00:00Z".to_string(),
            },
        ],
        hypotheses: vec![IntelHypothesis {
            id: "hyp-1".to_string(),
            client_key: "roofing-baseline".to_string(),
            niche: "residential_replacement".to_string(),
            statement: "As Google shifts toward AI Mode / conversational Search, verified GBP reviews + structured storm-claim pages protect inspection volume.".to_string(),
            caveat: "Monitor LSA + Maps pack share vs organic blue-link CTR monthly.".to_string(),
            strength: "strong".to_string(),
            status: "active".to_string(),
            observed_at: "2026-11-30".to_string(),
        }],
        notification_rules: fallback_rules_list(),
    }
}

pub async fn get_intel() -> RebootIntelPayload {
    if let Some(cached) = cache_get() {
        return cached;
    }
    let Some(cfg) = load_supabase_config() else {
        return fallback_payload();
    };
    let Ok(client) = reqwest::Client::builder()
        .timeout(Duration::from_secs(6))
        .build()
    else {
        return fallback_payload();
    };

    let (lessons_r, jobs_r, hyps_r, rules_r) = tokio::join!(
        pg_get_profile(
            &client,
            &cfg,
            "public",
            "/rest/v1/lessons?select=id,client_key,scope,lesson,decision_it_changes,outcome,created_at&order=created_at.desc&limit=40"
        ),
        pg_get_profile(
            &client,
            &cfg,
            "public",
            "/rest/v1/research_jobs?select=id,client_key,kind,status,due_at,gaps,created_at&order=created_at.desc&limit=25"
        ),
        pg_get_profile(
            &client,
            &cfg,
            "public",
            "/rest/v1/hypotheses?select=id,client_key,niche,statement,caveat,strength,status,observed_at&order=observed_at.desc&limit=20"
        ),
        pg_get_profile(
            &client,
            &cfg,
            "rc",
            "/rest/v1/notification_rules?select=trigger_key,seat,name,level,frequency,enabled&order=seat,trigger_key"
        ),
    );

    if lessons_r.is_none() && jobs_r.is_none() && hyps_r.is_none() && rules_r.is_none() {
        return fallback_payload();
    }

    let (working_lessons, not_working_lessons) = parse_lessons(lessons_r.unwrap_or_default());
    let payload = RebootIntelPayload {
        mode: "live".to_string(),
        working_lessons,
        not_working_lessons,
        research_jobs: parse_research_jobs(jobs_r.unwrap_or_default()),
        hypotheses: parse_hypotheses(hyps_r.unwrap_or_default()),
        notification_rules: parse_rules(rules_r.unwrap_or_default()),
    };
    cache_set(&payload);
    payload
}

pub async fn toggle_notification_rule(
    trigger_key: &str,
    enabled: bool,
) -> Result<NotificationRule, (StatusCode, String)> {
    let Some(cfg) = load_supabase_config() else {
        let map = FALLBACK_RULES.get_or_init(|| Mutex::new(HashMap::new()));
        if let Ok(mut guard) = map.lock() {
            guard.insert(trigger_key.to_string(), enabled);
        }
        return fallback_rules_list()
            .into_iter()
            .find(|r| r.trigger_key == trigger_key)
            .ok_or_else(|| (StatusCode::NOT_FOUND, format!("Unknown rule: {trigger_key}")));
    };

    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(6))
        .build()
        .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?;
    let url = format!("{}/rest/v1/notification_rules?trigger_key=eq.{}", cfg.ops_url, trigger_key);
    let resp = client
        .patch(&url)
        .header("apikey", &cfg.ops_key)
        .header("Authorization", format!("Bearer {}", cfg.ops_key))
        .header("Content-Profile", "rc")
        .header("Accept-Profile", "rc")
        .header("Prefer", "return=representation")
        .json(&json!({ "enabled": enabled }))
        .send()
        .await
        .map_err(|e| (StatusCode::BAD_GATEWAY, e.to_string()))?;

    if !resp.status().is_success() {
        let code = StatusCode::from_u16(resp.status().as_u16()).unwrap_or(StatusCode::BAD_GATEWAY);
        let msg = resp.text().await.unwrap_or_else(|_| "Supabase error".to_string());
        return Err((code, msg));
    }

    let rows = resp
        .json::<Vec<Value>>()
        .await
        .map_err(|e| (StatusCode::BAD_GATEWAY, e.to_string()))?;
    let rule = parse_rules(rows)
        .into_iter()
        .next()
        .ok_or_else(|| (StatusCode::NOT_FOUND, format!("Rule not found: {trigger_key}")))?;
    invalidate_intel_cache();
    Ok(rule)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn outcome_classifier_separates_working_and_not_working() {
        assert!(!is_not_working_lesson("positive", "Exact match boosted conversions"));
        assert!(!is_not_working_lesson("worked", "Pinned H1 lifted CTR"));
        assert!(is_not_working_lesson("negative", "Any text"));
        assert!(is_not_working_lesson("wasted_spend", "Any text"));
        assert!(is_not_working_lesson("", "Triple-pinning RSAs forces Poor/Average Ad Strength"));
        assert!(is_not_working_lesson("", "Google Auto-Apply stays OFF everywhere"));
    }

    #[tokio::test]
    async fn fallback_toggle_updates_rule_state() {
        std::env::set_var("COMMANDDESK_REBOOT_FORCE_FALLBACK", "1");
        let updated = toggle_notification_rule("spend_pacing_off", true)
            .await
            .expect("toggle succeeds in fallback");
        assert!(updated.enabled);
        let payload = get_intel().await;
        assert_eq!(payload.mode, "local_fallback");
        assert!(!payload.working_lessons.is_empty());
        assert!(!payload.not_working_lessons.is_empty());
    }
}
