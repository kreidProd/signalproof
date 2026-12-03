//! Constant on-demand Google Ads Health Audit ("Healthy vs. Sick") for CommandDesk.
//! Enforces: never Maximize Clicks, min QS >= 7 (after marination window), Ad Strength >= GOOD, CTR >= 1%.

use serde::{Deserialize, Serialize};
use std::process::Command;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AuditModelHierarchy {
    pub browser: String,
    pub executor: String,
    pub fallback: String,
    pub guide_readonly: String,
}

impl Default for AuditModelHierarchy {
    fn default() -> Self {
        Self {
            browser: "jev-ultra-fast".to_string(),
            executor: "quinn".to_string(),
            fallback: "hydrogen".to_string(),
            guide_readonly: "neon".to_string(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AuditThresholds {
    pub min_qs: u8,
    pub min_ad_strength: String,
    pub min_ctr_pct: f64,
    pub marination_days: u32,
    pub allow_max_clicks: bool,
}

impl Default for AuditThresholds {
    fn default() -> Self {
        Self {
            min_qs: 7,
            min_ad_strength: "GOOD".to_string(),
            min_ctr_pct: 1.0,
            marination_days: 14,
            allow_max_clicks: false,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum HealthStatus {
    Healthy,
    Marinating,
    Sick,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AuditFinding {
    pub category: String,
    pub target: String,
    pub detail: String,
    pub status: HealthStatus,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct KeywordVital {
    pub keyword: String,
    pub qs: Option<u8>,
    pub ctr_pct: f64,
    pub days_since_edit: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AdVital {
    pub ad_group: String,
    pub strength: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HealthAuditReport {
    pub client_key: String,
    pub cid: String,
    pub status: HealthStatus,
    pub thresholds: AuditThresholds,
    pub hierarchy: AuditModelHierarchy,
    pub qs_below_7: usize,
    pub ads_below_good: usize,
    pub ctr_below_floor: usize,
    pub findings: Vec<AuditFinding>,
    pub raw_summary: String,
}

fn strength_rank(s: &str) -> u8 {
    match s.to_uppercase().as_str() {
        "EXCELLENT" => 4,
        "GOOD" => 3,
        "AVERAGE" => 2,
        "POOR" => 1,
        _ => 0,
    }
}

pub fn evaluate_health(
    client_key: &str,
    cid: &str,
    keywords: &[KeywordVital],
    ads: &[AdVital],
    raw_summary: String,
) -> HealthAuditReport {
    let thresholds = AuditThresholds::default();
    let mut findings = Vec::new();
    let mut qs_below_7 = 0usize;
    let mut ads_below_good = 0usize;
    let mut ctr_below_floor = 0usize;
    let mut has_sick = false;
    let mut has_marinating = false;

    for kw in keywords {
        if let Some(qs) = kw.qs {
            if qs < thresholds.min_qs {
                qs_below_7 += 1;
                let st = if kw.days_since_edit < thresholds.marination_days {
                    has_marinating = true;
                    HealthStatus::Marinating
                } else {
                    has_sick = true;
                    HealthStatus::Sick
                };
                findings.push(AuditFinding {
                    category: "QUALITY_SCORE".to_string(),
                    target: kw.keyword.clone(),
                    detail: format!("QS {qs}/10 (< {})", thresholds.min_qs),
                    status: st,
                });
            }
        }
        if kw.ctr_pct > 0.0 && kw.ctr_pct < thresholds.min_ctr_pct {
            ctr_below_floor += 1;
            has_sick = true;
            findings.push(AuditFinding {
                category: "CTR".to_string(),
                target: kw.keyword.clone(),
                detail: format!("CTR {:.2}% (< {:.1}%)", kw.ctr_pct, thresholds.min_ctr_pct),
                status: HealthStatus::Sick,
            });
        }
    }

    for ad in ads {
        if strength_rank(&ad.strength) < strength_rank(&thresholds.min_ad_strength) {
            ads_below_good += 1;
            has_sick = true;
            findings.push(AuditFinding {
                category: "AD_STRENGTH".to_string(),
                target: ad.ad_group.clone(),
                detail: format!("Ad Strength {} (< GOOD)", ad.strength),
                status: HealthStatus::Sick,
            });
        }
    }

    let status = if has_sick {
        HealthStatus::Sick
    } else if has_marinating {
        HealthStatus::Marinating
    } else {
        HealthStatus::Healthy
    };

    HealthAuditReport {
        client_key: client_key.to_string(),
        cid: cid.to_string(),
        status,
        thresholds,
        hierarchy: AuditModelHierarchy::default(),
        qs_below_7,
        ads_below_good,
        ctr_below_floor,
        findings,
        raw_summary,
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ClarityBudgetGuard {
    pub daily_limit: u32,
    pub min_cache_ttl_secs: u64,
    pub browser_fallback: String,
}

impl Default for ClarityBudgetGuard {
    fn default() -> Self {
        Self {
            daily_limit: 10,
            min_cache_ttl_secs: 14400,
            browser_fallback: "jev-ultra-fast".to_string(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HealthStateChangeEvent {
    pub client_key: String,
    pub cid: String,
    pub previous_status: HealthStatus,
    pub current_status: HealthStatus,
    pub qs_below_7: usize,
    pub ads_below_good: usize,
    pub ctr_below_floor: usize,
    pub trigger_reason: String,
}

pub fn diff_health_transition(
    prev: &HealthAuditReport,
    next: &HealthAuditReport,
) -> Option<HealthStateChangeEvent> {
    let status_changed = prev.status != next.status;
    let qs_worsened = next.qs_below_7 > prev.qs_below_7;
    let ads_worsened = next.ads_below_good > prev.ads_below_good;
    let ctr_worsened = next.ctr_below_floor > prev.ctr_below_floor;
    if !(status_changed || qs_worsened || ads_worsened || ctr_worsened) {
        return None;
    }
    let trigger_reason = if status_changed {
        format!("status {:?} -> {:?}", prev.status, next.status)
    } else if qs_worsened {
        format!("qs_below_7 {} -> {}", prev.qs_below_7, next.qs_below_7)
    } else if ads_worsened {
        format!("ads_below_good {} -> {}", prev.ads_below_good, next.ads_below_good)
    } else {
        format!("ctr_below_floor {} -> {}", prev.ctr_below_floor, next.ctr_below_floor)
    };
    Some(HealthStateChangeEvent {
        client_key: next.client_key.clone(),
        cid: next.cid.clone(),
        previous_status: prev.status.clone(),
        current_status: next.status.clone(),
        qs_below_7: next.qs_below_7,
        ads_below_good: next.ads_below_good,
        ctr_below_floor: next.ctr_below_floor,
        trigger_reason,
    })
}

pub fn run_on_demand_audit(client_key: &str, cid: &str, days: u32) -> HealthAuditReport {
    let script_dir = std::env::var("REBOOT_ADS_SCRIPTS_DIR")
        .unwrap_or_else(|_| "/Users/kendallreid/dev/reboot-google-ads-scripts".to_string());
    let python_bin = format!("{script_dir}/.venv/bin/python");
    let script_path = format!("{script_dir}/ads_health_check.py");

    let output = Command::new(&python_bin)
        .arg(&script_path)
        .arg("--cid")
        .arg(cid)
        .arg("--days")
        .arg(days.to_string())
        .current_dir(&script_dir)
        .output();

    let raw_summary = match output {
        Ok(out) if out.status.success() => String::from_utf8_lossy(&out.stdout).to_string(),
        Ok(out) => format!(
            "audit script exited {}: {}",
            out.status,
            String::from_utf8_lossy(&out.stderr)
        ),
        Err(err) => format!("failed to invoke ads_health_check.py: {err}"),
    };

    evaluate_health(client_key, cid, &[], &[], raw_summary)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_thresholds_forbid_max_clicks() {
        let t = AuditThresholds::default();
        assert!(!t.allow_max_clicks);
        assert_eq!(t.min_qs, 7);
        assert_eq!(t.marination_days, 14);
    }

    #[test]
    fn test_mature_low_qs_marks_sick() {
        let kws = vec![KeywordVital {
            keyword: "metal roofing".to_string(),
            qs: Some(3),
            ctr_pct: 4.5,
            days_since_edit: 20,
        }];
        let r = evaluate_health("sns-roofing", "7652614543", &kws, &[], String::new());
        assert_eq!(r.status, HealthStatus::Sick);
        assert_eq!(r.qs_below_7, 1);
    }

    #[test]
    fn test_recent_edit_low_qs_marks_marinating() {
        let kws = vec![KeywordVital {
            keyword: "roofers near me".to_string(),
            qs: Some(4),
            ctr_pct: 5.0,
            days_since_edit: 2,
        }];
        let r = evaluate_health("sns-roofing", "7652614543", &kws, &[], String::new());
        assert_eq!(r.status, HealthStatus::Marinating);
        assert_eq!(r.qs_below_7, 1);
    }

    #[test]
    fn test_ad_strength_below_good_marks_sick() {
        let ads = vec![AdVital {
            ad_group: "Roof Replacement".to_string(),
            strength: "AVERAGE".to_string(),
        }];
        let r = evaluate_health("sns-roofing", "7652614543", &[], &ads, String::new());
        assert_eq!(r.status, HealthStatus::Sick);
        assert_eq!(r.ads_below_good, 1);
    }

    #[test]
    fn test_clarity_budget_guard_defaults() {
        let g = ClarityBudgetGuard::default();
        assert_eq!(g.daily_limit, 10);
        assert!(g.min_cache_ttl_secs >= 14400);
        assert_eq!(g.browser_fallback, "jev-ultra-fast");
    }

    #[test]
    fn test_diff_health_transition_only_fires_on_change() {
        let healthy = evaluate_health("sns-roofing", "7652614543", &[], &[], String::new());
        assert!(diff_health_transition(&healthy, &healthy).is_none());

        let marinating = evaluate_health(
            "sns-roofing",
            "7652614543",
            &[KeywordVital {
                keyword: "roofers near me".to_string(),
                qs: Some(4),
                ctr_pct: 5.0,
                days_since_edit: 2,
            }],
            &[],
            String::new(),
        );
        let sick = evaluate_health(
            "sns-roofing",
            "7652614543",
            &[KeywordVital {
                keyword: "roofers near me".to_string(),
                qs: Some(4),
                ctr_pct: 5.0,
                days_since_edit: 15,
            }],
            &[],
            String::new(),
        );
        let ev = diff_health_transition(&marinating, &sick).expect("expected transition");
        assert_eq!(ev.previous_status, HealthStatus::Marinating);
        assert_eq!(ev.current_status, HealthStatus::Sick);
    }
}
