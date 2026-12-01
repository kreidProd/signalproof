use std::collections::HashMap;

use serde::{Deserialize, Serialize};

use crate::models::{Scan, ScanEvidence, ScriptEvidence, TrackerEvidence};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct ScanDiff {
    pub has_regression: bool,
    pub summary: String,
    pub new_post_optout_trackers: Vec<String>,
    pub new_scripts: Vec<String>,
    pub mutated_script_hashes: Vec<String>,
    pub removed_sri_scripts: Vec<String>,
    pub csp_removed: bool,
    pub dns_downgraded: bool,
}

fn post_optout_urls(trackers: &[TrackerEvidence]) -> Vec<String> {
    trackers
        .iter()
        .filter(|t| t.phase.eq_ignore_ascii_case("post_opt_out"))
        .map(|t| t.url.clone())
        .collect()
}

fn script_map(scripts: &[ScriptEvidence]) -> HashMap<&str, &ScriptEvidence> {
    scripts.iter().map(|s| (s.url.as_str(), s)).collect()
}

fn posture_rank(posture: Option<&str>) -> u8 {
    match posture.unwrap_or("unknown").to_ascii_lowercase().as_str() {
        "strong" => 3,
        "moderate" => 2,
        "weak" => 1,
        _ => 0,
    }
}

fn diff_trackers(prev_ev: &ScanEvidence, curr_ev: &ScanEvidence) -> Vec<String> {
    let prev_urls = post_optout_urls(&prev_ev.trackers);
    post_optout_urls(&curr_ev.trackers)
        .into_iter()
        .filter(|u| !prev_urls.contains(u))
        .collect()
}

fn diff_scripts(
    prev_ev: &ScanEvidence,
    curr_ev: &ScanEvidence,
) -> (Vec<String>, Vec<String>, Vec<String>) {
    let prev_map = script_map(&prev_ev.scripts);
    let mut new_scripts = Vec::new();
    let mut mutated = Vec::new();
    let mut removed_sri = Vec::new();

    for curr in &curr_ev.scripts {
        match prev_map.get(curr.url.as_str()) {
            None => new_scripts.push(curr.url.clone()),
            Some(prev) => {
                if prev.sha256 != curr.sha256 {
                    mutated.push(curr.url.clone());
                }
                if prev.sri_present && !curr.sri_present {
                    removed_sri.push(curr.url.clone());
                }
            }
        }
    }
    (new_scripts, mutated, removed_sri)
}

pub fn compute_scan_diff(
    prev: &Scan,
    curr: &Scan,
    prev_dns: Option<&str>,
    curr_dns: Option<&str>,
) -> ScanDiff {
    let prev_ev = prev.parsed_evidence();
    let curr_ev = curr.parsed_evidence();

    let new_post_optout_trackers = diff_trackers(&prev_ev, &curr_ev);
    let (new_scripts, mutated_script_hashes, removed_sri_scripts) =
        diff_scripts(&prev_ev, &curr_ev);
    let csp_removed = prev.csp_present && !curr.csp_present;
    let dns_downgraded = posture_rank(curr_dns) < posture_rank(prev_dns);

    let has_regression = !new_post_optout_trackers.is_empty()
        || !new_scripts.is_empty()
        || !mutated_script_hashes.is_empty()
        || !removed_sri_scripts.is_empty()
        || csp_removed
        || dns_downgraded;

    let summary = if has_regression {
        format!(
            "Observed changes: {} new post-opt-out trackers, {} new scripts, {} mutated hashes, {} removed SRI, csp_removed={}, dns_downgraded={}.",
            new_post_optout_trackers.len(),
            new_scripts.len(),
            mutated_script_hashes.len(),
            removed_sri_scripts.len(),
            csp_removed,
            dns_downgraded
        )
    } else {
        "No technical regressions observed compared to the previous baseline scan.".to_string()
    };

    ScanDiff {
        has_regression,
        summary,
        new_post_optout_trackers,
        new_scripts,
        mutated_script_hashes,
        removed_sri_scripts,
        csp_removed,
        dns_downgraded,
    }
}
