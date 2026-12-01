import json
import subprocess
import sys
from pathlib import Path

from reboot_sop_runner import ADS_STAGES, SEO_STAGES, run_readonly_stage

RUNNER = Path(__file__).resolve().parent / "reboot_sop_runner.py"


def test_all_ads_stages_run_readonly():
    for stage in ADS_STAGES:
        res = run_readonly_stage("sns-roofing", "ads", stage, "readonly")
        assert res["status"] == "ok"
        assert res["mode"] == "readonly"
        assert res["ready_for_gate"] is True
        assert len(res["checks"]) >= 1
        assert res["hard_stop_reason"]


def test_all_seo_stages_run_readonly():
    for stage in SEO_STAGES:
        res = run_readonly_stage("whitestone", "seo", stage, "readonly")
        assert res["status"] == "ok"
        assert res["mode"] == "readonly"
        assert res["ready_for_gate"] is True
        assert len(res["checks"]) >= 1
        assert res["hard_stop_reason"]


def test_texas_legal_copy_guard_and_rsa_pinning_present():
    res = run_readonly_stage("sns-roofing", "ads", "phase_3_build", "readonly")
    names = {c["name"] for c in res["checks"]}
    assert "Texas legal copy guard" in names
    assert "RSA pinning rule" in names


def test_non_readonly_mode_is_rejected():
    proc = subprocess.run(
        [sys.executable, str(RUNNER), "--client", "sns-roofing", "--sop", "ads", "--stage", "phase_1_intake", "--mode", "apply"],
        capture_output=True,
        text=True,
        check=False,
    )
    assert proc.returncode == 2
    payload = json.loads(proc.stdout)
    assert payload["status"] == "error"
    assert "readonly" in payload["error"]
