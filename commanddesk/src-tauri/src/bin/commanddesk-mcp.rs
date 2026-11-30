use std::io::{self, BufRead, Write};
use std::net::{SocketAddr, TcpStream};
use std::time::Duration;

use commanddesk_lib::api::resolve_port;
use commanddesk_lib::db::AppDatabase;
use commanddesk_lib::mcp;
use serde_json::{json, Value};

fn main() {
    let db = AppDatabase::open_from_env().expect("failed to open CommandDesk SQLite database");
    let port = resolve_port();
    let stdin = io::stdin();
    let stdout = io::stdout();
    let mut out = io::BufWriter::new(stdout.lock());

    for line in stdin.lock().lines() {
        let Ok(raw) = line else {
            break;
        };
        let trimmed = raw.trim();
        if trimmed.is_empty() {
            continue;
        }
        process_line(&db, port, trimmed, &mut out);
    }
}

fn process_line(db: &AppDatabase, port: u16, line: &str, out: &mut impl Write) {
    let parsed: Result<Value, _> = serde_json::from_str(line);
    let resp = match parsed {
        Ok(req) => {
            let outcome = mcp::handle_jsonrpc(db, req);
            if outcome.mutated {
                trigger_refresh_async(port);
            }
            outcome.response
        }
        Err(e) => Some(json!({
            "jsonrpc": "2.0",
            "id": Value::Null,
            "error": { "code": -32700, "message": format!("parse error: {e}") }
        })),
    };

    if let Some(val) = resp {
        if let Ok(text) = serde_json::to_string(&val) {
            let _ = writeln!(out, "{text}");
            let _ = out.flush();
        }
    }
}

fn trigger_refresh_async(port: u16) {
    std::thread::spawn(move || {
        let addr = SocketAddr::from(([127, 0, 0, 1], port));
        if let Ok(mut stream) = TcpStream::connect_timeout(&addr, Duration::from_millis(50)) {
            let _ = stream.set_write_timeout(Some(Duration::from_millis(50)));
            let req = format!(
                "POST /api/internal/refresh HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"
            );
            let _ = stream.write_all(req.as_bytes());
        }
    });
}
