from reboot_client_connectors import fallback_payload, fetch_ga4_status


def test_fallback_payload_contains_rsas_keywords_and_analytics():
    res = fallback_payload("sns-roofing", "765-261-4543", "G-12345", "clr-123")
    assert res["mode"] == "fallback"
    assert res["ads_detail"]["connected"] is True
    assert len(res["ads_detail"]["rsas"]) >= 2
    assert len(res["ads_detail"]["rsas"][0]["headlines"]) >= 4
    assert len(res["ads_detail"]["keywords"]) >= 3
    assert res["ga4"]["connected"] is True
    assert res["clarity"]["connected"] is True


def test_missing_ga4_reports_honest_unavailable():
    res = fetch_ga4_status(None, {})
    assert res["connected"] is False
    assert "Missing" in res["status_note"]
