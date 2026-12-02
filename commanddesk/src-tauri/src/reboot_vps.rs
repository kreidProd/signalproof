use std::process::Command;

use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use serde_json::Value;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VpsJobStatus {
    pub unit: String,
    pub service: String,
    pub next_run: String,
    pub last_run: String,
    pub active_state: String,
    pub sub_state: String,
    pub result: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VpsJobsPayload {
    pub host: String,
    pub available: bool,
    pub synced_at: String,
    pub jobs: Vec<VpsJobStatus>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VpsTriggerResult {
    pub unit: String,
    pub ok: bool,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VpsLogsPayload {
    pub unit: String,
    pub lines: Vec<String>,
}

/// Validates that `unit` is a safe `reboot-*.service` systemd unit name.
pub fn is_valid_reboot_service(unit: &str) -> bool {
    if unit.len() < 16 || unit.len() > 80 {
        return false;
    }
    if !unit.starts_with("reboot-") || !unit.ends_with(".service") {
        return false;
    }
    if unit.contains('@') || unit.contains("..") || unit.contains('/') {
        return false;
    }
    unit.bytes()
        .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || matches!(b, b'-' | b'_' | b'.'))
}

fn format_systemd_ts(val: Option<&Value>) -> String {
    match val {
        Some(Value::Number(n)) => n
            .as_i64()
            .and_then(DateTime::<Utc>::from_timestamp_micros)
            .map(|dt| dt.to_rfc3339())
            .unwrap_or_else(|| "-".to_string()),
        Some(Value::String(s)) if !s.trim().is_empty() => s.trim().to_string(),
        _ => "-".to_string(),
    }
}

fn parse_show_props(raw: &str) -> (String, String, String) {
    let mut active = "unknown".to_string();
    let mut sub = "unknown".to_string();
    let mut result = "unknown".to_string();
    for line in raw.lines() {
        if let Some(v) = line.strip_prefix("ActiveState=") {
            active = v.trim().to_string();
        } else if let Some(v) = line.strip_prefix("SubState=") {
            sub = v.trim().to_string();
        } else if let Some(v) = line.strip_prefix("Result=") {
            result = v.trim().to_string();
        }
    }
    (active, sub, result)
}

fn query_service_state(service: &str) -> (String, String, String) {
    let out = Command::new("systemctl")
        .args([
            "show",
            service,
            "--property=ActiveState,SubState,Result",
            "--no-pager",
        ])
        .output();
    match out {
        Ok(o) if o.status.success() => parse_show_props(&String::from_utf8_lossy(&o.stdout)),
        _ => ("unknown".into(), "unknown".into(), "unknown".into()),
    }
}

/// Parses `systemctl list-timers --output=json` output into `VpsJobStatus` rows.
pub fn parse_timers_json(raw: &str) -> Result<Vec<VpsJobStatus>, String> {
    let items: Vec<Value> = serde_json::from_str(raw).map_err(|e| e.to_string())?;
    let mut jobs = Vec::new();
    for item in items {
        let unit = item.get("unit").and_then(Value::as_str).unwrap_or("").trim();
        let service = item
            .get("activates")
            .and_then(Value::as_str)
            .unwrap_or("")
            .trim();
        if !is_valid_reboot_service(service) {
            continue;
        }
        jobs.push(VpsJobStatus {
            unit: unit.to_string(),
            service: service.to_string(),
            next_run: format_systemd_ts(item.get("next")),
            last_run: format_systemd_ts(item.get("last")),
            active_state: "unknown".to_string(),
            sub_state: "unknown".to_string(),
            result: "unknown".to_string(),
        });
    }
    Ok(jobs)
}

fn detect_host() -> String {
    std::env::var("COMMANDDESK_VPS_HOST")
        .ok()
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| "reboot-ops-vm".to_string())
}

pub fn list_vps_jobs() -> VpsJobsPayload {
    let synced_at = Utc::now().to_rfc3339();
    let host = detect_host();
    let out = Command::new("systemctl")
        .args([
            "list-timers",
            "reboot-*",
            "--all",
            "--no-pager",
            "--no-legend",
            "--output=json",
        ])
        .output();

    let Ok(output) = out else {
        return VpsJobsPayload {
            host,
            available: false,
            synced_at,
            jobs: Vec::new(),
        };
    };
    if !output.status.success() {
        return VpsJobsPayload {
            host,
            available: false,
            synced_at,
            jobs: Vec::new(),
        };
    }

    let raw = String::from_utf8_lossy(&output.stdout);
    let Ok(mut jobs) = parse_timers_json(&raw) else {
        return VpsJobsPayload {
            host,
            available: false,
            synced_at,
            jobs: Vec::new(),
        };
    };

    for job in &mut jobs {
        let (active, sub, result) = query_service_state(&job.service);
        job.active_state = active;
        job.sub_state = sub;
        job.result = result;
    }

    VpsJobsPayload {
        host,
        available: true,
        synced_at,
        jobs,
    }
}

pub fn trigger_vps_job(unit: &str) -> Result<VpsTriggerResult, (u16, String)> {
    if !is_valid_reboot_service(unit) {
        return Err((400, "invalid reboot service unit".to_string()));
    }
    let output = Command::new("sudo")
        .args(["-n", "/usr/bin/systemctl", "start", "--no-block", unit])
        .output()
        .map_err(|e| (500, format!("failed to run systemctl: {e}")))?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        return Err((
            500,
            if stderr.is_empty() {
                "systemctl start failed".to_string()
            } else {
                stderr
            },
        ));
    }

    Ok(VpsTriggerResult {
        unit: unit.to_string(),
        ok: true,
        message: "Started asynchronously via systemd".to_string(),
    })
}

pub fn get_vps_job_logs(unit: &str, max_lines: usize) -> Result<VpsLogsPayload, (u16, String)> {
    if !is_valid_reboot_service(unit) {
        return Err((400, "invalid reboot service unit".to_string()));
    }
    let count = max_lines.clamp(1, 100);
    let count_str = count.to_string();
    let output = Command::new("journalctl")
        .args([
            "-u",
            unit,
            "-n",
            &count_str,
            "--no-pager",
            "--output=short-iso",
        ])
        .output()
        .map_err(|e| (500, format!("failed to run journalctl: {e}")))?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        return Err((
            500,
            if stderr.is_empty() {
                "journalctl failed".to_string()
            } else {
                stderr
            },
        ));
    }

    let lines = String::from_utf8_lossy(&output.stdout)
        .lines()
        .map(str::to_string)
        .collect();

    Ok(VpsLogsPayload {
        unit: unit.to_string(),
        lines,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_reboot_service_units() {
        let cases = [
            ("reboot-sync.service", true),
            ("reboot-ml-weekly.service", true),
            ("reboot-upload-watch-weekly.service", true),
            ("reboot-alert@.service", false),
            ("reboot-alert@foo.service", false),
            ("reboot-sync.timer", false),
            ("caddy.service", false),
            ("reboot-../etc.service", false),
            ("reboot-a;rm.service", false),
            ("reboot-a b.service", false),
            ("reboot-.service", false),
        ];
        for (unit, expected) in cases {
            assert_eq!(is_valid_reboot_service(unit), expected, "unit={unit}");
        }
    }

    #[test]
    fn parses_systemd_timers_json() {
        let sample = r#"[
            {"unit":"reboot-sync.timer","activates":"reboot-sync.service","next":1796188235000000,"last":1796187935000000},
            {"unit":"reboot-alert@.timer","activates":"reboot-alert@.service","next":null,"last":null},
            {"unit":"apt-daily.timer","activates":"apt-daily.service","next":null,"last":null}
        ]"#;
        let jobs = parse_timers_json(sample).expect("parse timers");
        assert_eq!(jobs.len(), 1);
        assert_eq!(jobs[0].unit, "reboot-sync.timer");
        assert_eq!(jobs[0].service, "reboot-sync.service");
        assert!(jobs[0].next_run.starts_with("2026-"));
        assert!(jobs[0].last_run.starts_with("2026-"));
    }
}
