use commanddesk_lib::api::{resolve_port, serve};
use commanddesk_lib::db::AppDatabase;

#[tokio::main]
async fn main() {
    let (port, seed_stress) = parse_args();
    let db = AppDatabase::open_from_env().expect("failed to open CommandDesk SQLite database");
    if let Some(count) = seed_stress {
        db.seed_stress_dataset(count)
            .expect("failed to seed stress dataset");
        eprintln!("Seeded stress dataset with {count} issues");
    }
    eprintln!("CommandDesk local_api listening on http://127.0.0.1:{port}");
    serve(db, port).await.expect("local_api server failed");
}

fn parse_args() -> (u16, Option<usize>) {
    let mut port = resolve_port();
    let mut seed_stress = None;
    let mut args = std::env::args().skip(1);
    while let Some(arg) = args.next() {
        if arg == "--port" {
            if let Some(val) = args.next() {
                if let Ok(p) = val.parse::<u16>() {
                    port = p;
                }
            }
        } else if arg == "--seed-stress" {
            if let Some(val) = args.next() {
                if let Ok(n) = val.parse::<usize>() {
                    seed_stress = Some(n);
                }
            }
        }
    }
    (port, seed_stress)
}
