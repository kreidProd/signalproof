use crate::models::ScriptEvidence;

fn sanitize_csv_formula(value: &str) -> String {
    let starts_unsafe = value
        .chars()
        .next()
        .is_some_and(|c| matches!(c, '=' | '+' | '-' | '@' | '\t' | '\r'));
    if starts_unsafe {
        format!("'{value}")
    } else {
        value.to_string()
    }
}

pub fn escape_csv_field(raw: &str) -> String {
    let safe = sanitize_csv_formula(raw);
    let needs_quotes = safe.contains([',', '"', '\n', '\r']);
    if needs_quotes {
        let doubled = safe.replace('"', "\"\"");
        format!("\"{doubled}\"")
    } else {
        safe
    }
}

pub fn build_pci_script_inventory_csv(domain: &str, scripts: &[ScriptEvidence]) -> String {
    let mut out = String::from(
        "domain,script_url,sha256,sri_present,sri_integrity,csp_covered,first_seen_at\n",
    );
    for script in scripts {
        let sri_integrity = script.sri_integrity.as_deref().unwrap_or("");
        let row = [
            escape_csv_field(domain),
            escape_csv_field(&script.url),
            escape_csv_field(&script.sha256),
            escape_csv_field(if script.sri_present { "true" } else { "false" }),
            escape_csv_field(sri_integrity),
            escape_csv_field(if script.csp_covered { "true" } else { "false" }),
            escape_csv_field(&script.first_seen_at),
        ]
        .join(",");
        out.push_str(&row);
        out.push('\n');
    }
    out
}
