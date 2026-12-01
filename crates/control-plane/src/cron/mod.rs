pub mod audit_log;
pub mod regression;

use std::time::Duration;

use crate::state::AppState;

pub fn spawn_cron_loops(state: AppState) {
    let reg_state = state.clone();
    tokio::spawn(async move {
        loop {
            if let Err(err) = regression::run_regression_cycle(&reg_state).await {
                tracing::warn!(error = %err, "regression cron cycle failed");
            }
            tokio::time::sleep(Duration::from_secs(3600)).await;
        }
    });

    tokio::spawn(async move {
        loop {
            if let Err(err) = audit_log::run_audit_log_cycle(&state).await {
                tracing::warn!(error = %err, "audit log cron cycle failed");
            }
            tokio::time::sleep(Duration::from_secs(86400)).await;
        }
    });
}
