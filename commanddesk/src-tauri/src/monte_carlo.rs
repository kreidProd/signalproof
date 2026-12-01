use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RooferMonteCarlo {
    pub client_key: String,
    pub trials: u32,
    pub p10_inspections: f64,
    pub p50_inspections: f64,
    pub p90_inspections: f64,
    pub p10_spend_usd: f64,
    pub p50_spend_usd: f64,
    pub p90_spend_usd: f64,
    pub p50_cpi_usd: Option<f64>,
    pub hit_goal_prob_pct: f64,
    pub risk_band: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CroMonteCarlo {
    pub trials: u32,
    pub p10_closed: f64,
    pub p50_closed: f64,
    pub p90_closed: f64,
    pub p10_mrr_usd: f64,
    pub p50_mrr_usd: f64,
    pub p90_mrr_usd: f64,
    pub p50_setup_fees_usd: f64,
    pub hit_target_prob_pct: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StressSimulationReport {
    pub trials: u32,
    pub stale_hash_rejections: u32,
    pub storm_burst_events: u32,
    pub missing_data_cases: u32,
    pub invariants_passed: bool,
}

struct Xorshift64Star {
    state: u64,
}

impl Xorshift64Star {
    fn new(seed: u64) -> Self {
        Self {
            state: if seed == 0 { 0x9E37_79B9_7F4A_7C15 } else { seed },
        }
    }

    fn next_u64(&mut self) -> u64 {
        let mut x = self.state;
        x ^= x >> 12;
        x ^= x << 25;
        x ^= x >> 27;
        self.state = x;
        x.wrapping_mul(0x2545_F491_4F6C_DD1D)
    }

    fn next_f64(&mut self) -> f64 {
        let bits = self.next_u64() >> 11;
        ((bits as f64) + 0.5) / ((1u64 << 53) as f64)
    }

    fn next_normal(&mut self) -> f64 {
        let u1 = self.next_f64().clamp(1e-12, 1.0 - 1e-12);
        let u2 = self.next_f64();
        let r = (-2.0 * u1.ln()).sqrt();
        r * (2.0 * std::f64::consts::PI * u2).cos()
    }
}

fn percentile(sorted: &[f64], p: f64) -> f64 {
    if sorted.is_empty() {
        return 0.0;
    }
    let idx = ((sorted.len() - 1) as f64 * p.clamp(0.0, 1.0)).round() as usize;
    sorted[idx.min(sorted.len() - 1)]
}

fn round2(val: f64) -> f64 {
    (val * 100.0).round() / 100.0
}

fn classify_risk_band(prob_pct: f64) -> String {
    if prob_pct >= 75.0 {
        "On track".to_string()
    } else if prob_pct >= 45.0 {
        "Watch".to_string()
    } else {
        "At risk".to_string()
    }
}

#[allow(clippy::too_many_arguments)]
pub fn simulate_roofer_pace(
    client_key: &str,
    current_inspections: f64,
    current_spend_usd: f64,
    goal_target: f64,
    day_of_cycle: i64,
    cycle_days: i64,
    trials: u32,
    seed: u64,
) -> RooferMonteCarlo {
    let n = trials.max(1);
    let safe_cycle = cycle_days.max(1) as f64;
    let safe_day = day_of_cycle.clamp(1, cycle_days.max(1)) as f64;
    let remaining_days = (safe_cycle - safe_day).max(0.0);
    let daily_insp_rate = (current_inspections.max(0.0) / safe_day).max(0.05);
    let daily_spend_rate = (current_spend_usd.max(0.0) / safe_day).max(50.0);
    let mut rng = Xorshift64Star::new(seed);
    let mut insps = Vec::with_capacity(n as usize);
    let mut spends = Vec::with_capacity(n as usize);
    let mut hits = 0u32;
    let safe_goal = goal_target.max(0.0);

    for _ in 0..n {
        let insp_factor = (1.0 + 0.28 * rng.next_normal()).clamp(0.2, 2.5);
        let spend_factor = (1.0 + 0.16 * rng.next_normal()).clamp(0.4, 2.0);
        let proj_insp = current_inspections.max(0.0) + remaining_days * daily_insp_rate * insp_factor;
        let proj_spend = current_spend_usd.max(0.0) + remaining_days * daily_spend_rate * spend_factor;
        if safe_goal > 0.0 && proj_insp >= safe_goal {
            hits += 1;
        }
        insps.push(proj_insp);
        spends.push(proj_spend);
    }

    insps.sort_by(f64::total_cmp);
    spends.sort_by(f64::total_cmp);
    let p50_insp = percentile(&insps, 0.50);
    let p50_spend = percentile(&spends, 0.50);
    let hit_prob = if safe_goal <= 0.0 {
        0.0
    } else {
        round2((hits as f64 / n as f64) * 100.0).clamp(0.0, 100.0)
    };
    let p50_cpi = if p50_insp > 0.0 {
        Some(round2(p50_spend / p50_insp))
    } else {
        None
    };

    RooferMonteCarlo {
        client_key: client_key.to_string(),
        trials: n,
        p10_inspections: round2(percentile(&insps, 0.10)),
        p50_inspections: round2(p50_insp),
        p90_inspections: round2(percentile(&insps, 0.90)),
        p10_spend_usd: round2(percentile(&spends, 0.10)),
        p50_spend_usd: round2(p50_spend),
        p90_spend_usd: round2(percentile(&spends, 0.90)),
        p50_cpi_usd: p50_cpi,
        hit_goal_prob_pct: hit_prob,
        risk_band: classify_risk_band(hit_prob),
    }
}

#[allow(clippy::too_many_arguments)]
pub fn simulate_cro_funnel(
    connects: u32,
    book_rate: f64,
    show_rate: f64,
    close_rate: f64,
    avg_mrr_usd: f64,
    avg_setup_usd: f64,
    target_mrr_usd: f64,
    trials: u32,
    seed: u64,
) -> CroMonteCarlo {
    let n = trials.max(1);
    let br = book_rate.clamp(0.0, 1.0);
    let sr = show_rate.clamp(0.0, 1.0);
    let cr = close_rate.clamp(0.0, 1.0);
    let mut rng = Xorshift64Star::new(seed);
    let mut closed_vec = Vec::with_capacity(n as usize);
    let mut mrr_vec = Vec::with_capacity(n as usize);
    let mut setup_vec = Vec::with_capacity(n as usize);
    let mut hits = 0u32;

    for _ in 0..n {
        let step_connects = ((connects as f64) * (1.0 + 0.15 * rng.next_normal())).max(0.0);
        let eff_br = (br + 0.04 * rng.next_normal()).clamp(0.0, 1.0);
        let eff_sr = (sr + 0.06 * rng.next_normal()).clamp(0.0, 1.0);
        let eff_cr = (cr + 0.05 * rng.next_normal()).clamp(0.0, 1.0);
        let closed = step_connects * eff_br * eff_sr * eff_cr;
        let mrr = closed * avg_mrr_usd.max(0.0);
        let setup = closed * avg_setup_usd.max(0.0);
        if target_mrr_usd > 0.0 && mrr >= target_mrr_usd {
            hits += 1;
        }
        closed_vec.push(closed);
        mrr_vec.push(mrr);
        setup_vec.push(setup);
    }

    closed_vec.sort_by(f64::total_cmp);
    mrr_vec.sort_by(f64::total_cmp);
    setup_vec.sort_by(f64::total_cmp);
    let hit_prob = if target_mrr_usd <= 0.0 {
        0.0
    } else {
        round2((hits as f64 / n as f64) * 100.0).clamp(0.0, 100.0)
    };

    CroMonteCarlo {
        trials: n,
        p10_closed: round2(percentile(&closed_vec, 0.10)),
        p50_closed: round2(percentile(&closed_vec, 0.50)),
        p90_closed: round2(percentile(&closed_vec, 0.90)),
        p10_mrr_usd: round2(percentile(&mrr_vec, 0.10)),
        p50_mrr_usd: round2(percentile(&mrr_vec, 0.50)),
        p90_mrr_usd: round2(percentile(&mrr_vec, 0.90)),
        p50_setup_fees_usd: round2(percentile(&setup_vec, 0.50)),
        hit_target_prob_pct: hit_prob,
    }
}

pub fn run_ops_stress_simulation(trials: u32, seed: u64) -> StressSimulationReport {
    let n = trials.max(1);
    let mut rng = Xorshift64Star::new(seed);
    let mut stale_hash_rejections = 0u32;
    let mut storm_burst_events = 0u32;
    let mut missing_data_cases = 0u32;
    let mut invariants_passed = true;

    for i in 0..n {
        let r = rng.next_f64();
        let is_missing = r < 0.12;
        let is_storm = (0.12..0.25).contains(&r);
        let is_stale_hash = (i % 7) == 0 && r > 0.5;
        if is_missing {
            missing_data_cases += 1;
        }
        if is_storm {
            storm_burst_events += 1;
        }
        if is_stale_hash {
            stale_hash_rejections += 1;
        }

        let insp = if is_missing { 0.0 } else { (rng.next_f64() * 45.0).round() };
        let spend = if is_missing { 0.0 } else { rng.next_f64() * 18_000.0 };
        let goal = if is_storm { 20.0 } else { 30.0 };
        let sim = simulate_roofer_pace("stress-client", insp, spend, goal, (i % 30) as i64 + 1, 30, 50, seed.wrapping_add(i as u64));
        if sim.p10_inspections > sim.p50_inspections
            || sim.p50_inspections > sim.p90_inspections
            || !(0.0..=100.0).contains(&sim.hit_goal_prob_pct)
        {
            invariants_passed = false;
        }
    }

    StressSimulationReport {
        trials: n,
        stale_hash_rejections,
        storm_burst_events,
        missing_data_cases,
        invariants_passed,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn roofer_monte_carlo_is_deterministic_and_ordered() {
        let a = simulate_roofer_pace("sns-roofing", 14.0, 4200.0, 25.0, 15, 30, 10_000, 12345);
        let b = simulate_roofer_pace("sns-roofing", 14.0, 4200.0, 25.0, 15, 30, 10_000, 12345);
        assert_eq!(a.p50_inspections, b.p50_inspections);
        assert_eq!(a.hit_goal_prob_pct, b.hit_goal_prob_pct);
        assert!(a.p10_inspections <= a.p50_inspections);
        assert!(a.p50_inspections <= a.p90_inspections);
        assert!(a.p10_spend_usd <= a.p50_spend_usd);
        assert!(a.p50_spend_usd <= a.p90_spend_usd);
        assert!((0.0..=100.0).contains(&a.hit_goal_prob_pct));
    }

    #[test]
    fn roofer_monte_carlo_monotonic_with_progress() {
        let behind = simulate_roofer_pace("c1", 4.0, 2000.0, 25.0, 15, 30, 5_000, 99);
        let ahead = simulate_roofer_pace("c1", 20.0, 2000.0, 25.0, 15, 30, 5_000, 99);
        assert!(ahead.p50_inspections > behind.p50_inspections);
        assert!(ahead.hit_goal_prob_pct > behind.hit_goal_prob_pct);
    }

    #[test]
    fn cro_monte_carlo_handles_bounds_and_ten_thousand_trials() {
        let sim = simulate_cro_funnel(120, 0.35, 0.72, 0.28, 3500.0, 2500.0, 15000.0, 10_000, 777);
        assert_eq!(sim.trials, 10_000);
        assert!(sim.p10_closed <= sim.p50_closed && sim.p50_closed <= sim.p90_closed);
        assert!(sim.p10_mrr_usd <= sim.p50_mrr_usd && sim.p50_mrr_usd <= sim.p90_mrr_usd);
        assert!((0.0..=100.0).contains(&sim.hit_target_prob_pct));

        let zero = simulate_cro_funnel(0, 1.5, 1.2, 1.1, 3500.0, 2500.0, 1000.0, 1_000, 1);
        assert_eq!(zero.p50_closed, 0.0);
        assert_eq!(zero.hit_target_prob_pct, 0.0);
    }

    #[test]
    fn ten_thousand_trial_ops_stress_simulation_passes_invariants() {
        let report = run_ops_stress_simulation(10_000, 42);
        assert_eq!(report.trials, 10_000);
        assert!(report.invariants_passed);
        assert!(report.storm_burst_events > 0);
        assert!(report.missing_data_cases > 0);
        assert!(report.stale_hash_rejections > 0);
    }
}
