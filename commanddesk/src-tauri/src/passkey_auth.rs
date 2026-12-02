use std::collections::HashMap;
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

use chrono::Utc;
use rand::RngCore;
use rusqlite::params;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use url::Url;
use webauthn_rs::prelude::*;

use crate::db::{now_iso, AppDatabase};

const CHALLENGE_TTL_SECS: u64 = 300;
const SESSION_TTL_DAYS: i64 = 30;
const KENDALL_USER_UUID: Uuid = Uuid::from_u128(0x6b656e64_616c6c5f_72656964_00000001);

type PendingRegMap = Mutex<HashMap<String, (PasskeyRegistration, String, Instant)>>;
type PendingAuthMap = Mutex<HashMap<String, (PasskeyAuthentication, Instant)>>;

static PENDING_REG: OnceLock<PendingRegMap> = OnceLock::new();
static PENDING_AUTH: OnceLock<PendingAuthMap> = OnceLock::new();

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PasskeyStatusPayload {
    pub enrolled: bool,
    pub count: usize,
    pub rp_id: String,
    pub session_ttl_days: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RegisterStartInput {
    pub label: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RegisterStartPayload {
    pub challenge_id: String,
    pub public_key: serde_json::Value,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RegisterFinishInput {
    pub challenge_id: String,
    pub credential: RegisterPublicKeyCredential,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LoginStartPayload {
    pub challenge_id: String,
    pub public_key: serde_json::Value,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LoginFinishInput {
    pub challenge_id: String,
    pub credential: PublicKeyCredential,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AuthSessionPayload {
    pub token: String,
    pub expires_at: String,
    pub enrolled: bool,
}

fn rp_id_from_env() -> String {
    std::env::var("COMMANDDESK_RP_ID")
        .ok()
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| "ops.rebootmedia.us".to_string())
}

fn rp_origin_from_env() -> String {
    std::env::var("COMMANDDESK_RP_ORIGIN")
        .ok()
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| "https://ops.rebootmedia.us".to_string())
}

fn build_webauthn() -> Result<Webauthn, (u16, String)> {
    let rp_id = rp_id_from_env();
    let origin_str = rp_origin_from_env();
    let rp_origin = Url::parse(&origin_str)
        .map_err(|e| (500, format!("invalid COMMANDDESK_RP_ORIGIN: {e}")))?;
    WebauthnBuilder::new(&rp_id, &rp_origin)
        .map_err(|e| (500, format!("webauthn builder error: {e}")))?
        .rp_name("CommandDesk")
        .build()
        .map_err(|e| (500, format!("webauthn build error: {e}")))
}

pub fn sha256_hex(token: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(token.as_bytes());
    hex::encode(hasher.finalize())
}

pub fn create_session(db: &AppDatabase, credential_id: &str) -> Result<(String, String), String> {
    let mut bytes = [0u8; 32];
    rand::thread_rng().fill_bytes(&mut bytes);
    let raw_token = format!("cd_sess_{}", hex::encode(bytes));
    let token_hash = sha256_hex(&raw_token);
    let created_at = now_iso();
    let expires_at = (Utc::now() + chrono::Duration::days(SESSION_TTL_DAYS)).to_rfc3339();

    db.with_conn(|conn| {
        conn.execute(
            "INSERT INTO auth_sessions (token_hash, credential_id, created_at, expires_at) VALUES (?1, ?2, ?3, ?4)",
            params![token_hash, credential_id, created_at, expires_at],
        )
        .map_err(|e| format!("failed to store session: {e}"))?;
        Ok(())
    })?;

    Ok((raw_token, expires_at))
}

pub fn is_valid_session(db: &AppDatabase, raw_token: &str) -> bool {
    let trimmed = raw_token.trim();
    if trimmed.is_empty() {
        return false;
    }
    let token_hash = sha256_hex(trimmed);
    let now = now_iso();
    db.with_conn(|conn| {
        let count: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM auth_sessions WHERE token_hash = ?1 AND expires_at > ?2",
                params![token_hash, now],
                |row| row.get(0),
            )
            .unwrap_or(0);
        Ok(count > 0)
    })
    .unwrap_or(false)
}

fn load_passkeys(db: &AppDatabase) -> Result<Vec<(String, Passkey)>, (u16, String)> {
    db.with_conn(|conn| {
        let mut stmt = conn
            .prepare("SELECT id, passkey_json FROM passkey_credentials ORDER BY created_at ASC")
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |row| {
                let id: String = row.get(0)?;
                let json_str: String = row.get(1)?;
                Ok((id, json_str))
            })
            .map_err(|e| e.to_string())?;
        let mut out = Vec::new();
        for item in rows {
            let (id, json_str) = item.map_err(|e| e.to_string())?;
            let pk: Passkey = serde_json::from_str(&json_str).map_err(|e| e.to_string())?;
            out.push((id, pk));
        }
        Ok(out)
    })
    .map_err(|e| (500, e))
}

pub fn get_status(db: &AppDatabase) -> PasskeyStatusPayload {
    let count = db
        .with_conn(|conn| {
            let c: i64 = conn
                .query_row("SELECT COUNT(*) FROM passkey_credentials", [], |row| {
                    row.get(0)
                })
                .unwrap_or(0);
            Ok(c as usize)
        })
        .unwrap_or(0);
    PasskeyStatusPayload {
        enrolled: count > 0,
        count,
        rp_id: rp_id_from_env(),
        session_ttl_days: SESSION_TTL_DAYS as u32,
    }
}

pub fn start_register(
    db: &AppDatabase,
    label: Option<String>,
) -> Result<RegisterStartPayload, (u16, String)> {
    let webauthn = build_webauthn()?;
    let existing = load_passkeys(db)?;
    let exclude_ids: Vec<CredentialID> = existing
        .into_iter()
        .map(|(_, pk)| pk.cred_id().clone())
        .collect();
    let exclude = if exclude_ids.is_empty() {
        None
    } else {
        Some(exclude_ids)
    };
    let (ccr, reg_state) = webauthn
        .start_passkey_registration(KENDALL_USER_UUID, "kendall", "Kendall Reid", exclude)
        .map_err(|e| (500, format!("passkey registration start failed: {e}")))?;

    let challenge_id = Uuid::new_v4().to_string();
    let clean_label = label
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "Apple Passkey".to_string());
    let map = PENDING_REG.get_or_init(|| Mutex::new(HashMap::new()));
    if let Ok(mut guard) = map.lock() {
        guard.retain(|_, (_, _, ts)| ts.elapsed() < Duration::from_secs(CHALLENGE_TTL_SECS));
        guard.insert(challenge_id.clone(), (reg_state, clean_label, Instant::now()));
    }

    let public_key = serde_json::to_value(&ccr.public_key).map_err(|e| (500, e.to_string()))?;
    Ok(RegisterStartPayload {
        challenge_id,
        public_key,
    })
}

pub fn finish_register(
    db: &AppDatabase,
    input: RegisterFinishInput,
) -> Result<AuthSessionPayload, (u16, String)> {
    let (reg_state, label, created) = {
        let map = PENDING_REG.get_or_init(|| Mutex::new(HashMap::new()));
        let mut guard = map.lock().map_err(|_| (500, "challenge lock poisoned".into()))?;
        guard
            .remove(&input.challenge_id)
            .ok_or_else(|| (400, "invalid or expired registration challenge".to_string()))?
    };
    if created.elapsed() >= Duration::from_secs(CHALLENGE_TTL_SECS) {
        return Err((400, "registration challenge expired".to_string()));
    }

    let webauthn = build_webauthn()?;
    let sk = webauthn
        .finish_passkey_registration(&input.credential, &reg_state)
        .map_err(|e| (400, format!("passkey verification failed: {e}")))?;
    let cred_id = hex::encode(sk.cred_id().as_ref());
    let sk_json = serde_json::to_string(&sk).map_err(|e| (500, e.to_string()))?;
    let ts = now_iso();

    db.with_conn(|conn| {
        conn.execute(
            "INSERT OR REPLACE INTO passkey_credentials (id, label, passkey_json, created_at, last_used_at) VALUES (?1, ?2, ?3, ?4, ?4)",
            params![cred_id, label, sk_json, ts],
        )
        .map_err(|e| format!("failed to save passkey: {e}"))?;
        Ok(())
    })
    .map_err(|e| (500, e))?;

    let (token, expires_at) = create_session(db, &cred_id).map_err(|e| (500, e))?;
    Ok(AuthSessionPayload {
        token,
        expires_at,
        enrolled: true,
    })
}

pub fn start_login(db: &AppDatabase) -> Result<LoginStartPayload, (u16, String)> {
    let rows = load_passkeys(db)?;
    if rows.is_empty() {
        return Err((400, "no passkeys enrolled yet".to_string()));
    }
    let passkeys: Vec<Passkey> = rows.into_iter().map(|(_, pk)| pk).collect();
    let webauthn = build_webauthn()?;
    let (rcr, auth_state) = webauthn
        .start_passkey_authentication(&passkeys)
        .map_err(|e| (500, format!("passkey login start failed: {e}")))?;

    let challenge_id = Uuid::new_v4().to_string();
    let map = PENDING_AUTH.get_or_init(|| Mutex::new(HashMap::new()));
    if let Ok(mut guard) = map.lock() {
        guard.retain(|_, (_, ts)| ts.elapsed() < Duration::from_secs(CHALLENGE_TTL_SECS));
        guard.insert(challenge_id.clone(), (auth_state, Instant::now()));
    }

    let public_key = serde_json::to_value(&rcr.public_key).map_err(|e| (500, e.to_string()))?;
    Ok(LoginStartPayload {
        challenge_id,
        public_key,
    })
}

pub fn finish_login(
    db: &AppDatabase,
    input: LoginFinishInput,
) -> Result<AuthSessionPayload, (u16, String)> {
    let (auth_state, created) = {
        let map = PENDING_AUTH.get_or_init(|| Mutex::new(HashMap::new()));
        let mut guard = map.lock().map_err(|_| (500, "challenge lock poisoned".into()))?;
        guard
            .remove(&input.challenge_id)
            .ok_or_else(|| (400, "invalid or expired login challenge".to_string()))?
    };
    if created.elapsed() >= Duration::from_secs(CHALLENGE_TTL_SECS) {
        return Err((400, "login challenge expired".to_string()));
    }

    let webauthn = build_webauthn()?;
    let auth_result = webauthn
        .finish_passkey_authentication(&input.credential, &auth_state)
        .map_err(|e| (401, format!("passkey authentication failed: {e}")))?;

    let cred_id = hex::encode(auth_result.cred_id().as_ref());
    let mut rows = load_passkeys(db)?;
    for (id, pk) in &mut rows {
        if pk.update_credential(&auth_result) == Some(true) {
            let updated_json = serde_json::to_string(pk).map_err(|e| (500, e.to_string()))?;
            let ts = now_iso();
            let row_id = id.clone();
            db.with_conn(|conn| {
                conn.execute(
                    "UPDATE passkey_credentials SET passkey_json = ?1, last_used_at = ?2 WHERE id = ?3",
                    params![updated_json, ts, row_id],
                )
                .map_err(|e| e.to_string())?;
                Ok(())
            })
            .map_err(|e| (500, e))?;
        }
    }

    let (token, expires_at) = create_session(db, &cred_id).map_err(|e| (500, e))?;
    Ok(AuthSessionPayload {
        token,
        expires_at,
        enrolled: true,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn session_tokens_hash_and_validate() {
        let dir = std::env::temp_dir().join(format!("cd_pk_{}", Uuid::new_v4()));
        let db = AppDatabase::open_at(&dir.join("test.db")).unwrap();

        let st = get_status(&db);
        assert!(!st.enrolled);
        assert_eq!(st.count, 0);

        let (tok, exp) = create_session(&db, "cred-1").unwrap();
        assert!(tok.starts_with("cd_sess_"));
        assert!(!exp.is_empty());
        assert!(is_valid_session(&db, &tok));
        assert!(!is_valid_session(&db, "wrong_token"));

        let expired_hash = sha256_hex("expired_tok");
        db.with_conn(|conn| {
            conn.execute(
                "INSERT INTO auth_sessions (token_hash, credential_id, created_at, expires_at) VALUES (?1, 'cred-1', '2020-01-01T00:00:00Z', '2020-01-02T00:00:00Z')",
                params![expired_hash],
            )
            .map_err(|e| e.to_string())?;
            Ok(())
        })
        .unwrap();
        assert!(!is_valid_session(&db, "expired_tok"));

        let _ = std::fs::remove_dir_all(&dir);
    }
}
