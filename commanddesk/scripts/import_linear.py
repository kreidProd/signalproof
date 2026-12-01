#!/usr/bin/env python3
"""Import Linear team data from JSON fixture, Linear GraphQL, or Composio."""

from __future__ import annotations

import argparse
import json
import os
import sqlite3
import sys
import urllib.error
import urllib.request
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

LINEAR_GRAPHQL_URL = "https://api.linear.app/graphql"
COMPOSIO_ACTION_URL = (
    "https://backend.composio.dev/api/v2/actions/LINEAR_RUN_GRAPHQL_QUERY/execute"
)

LINEAR_READ_QUERY = """
query CommandDeskImport($teamKey: String!) {
  teams(filter: { key: { eq: $teamKey } }) {
    nodes {
      id
      key
      name
      projects(first: 50) {
        nodes { id name description color state }
      }
      cycles(first: 20) {
        nodes { id number name startsAt endsAt }
      }
      issues(first: 100) {
        nodes {
          id
          identifier
          title
          description
          priority
          createdAt
          updatedAt
          state { name type }
          project { id name }
          cycle { id name number startsAt endsAt }
          parent { identifier }
          labels { nodes { name color } }
          relations {
            nodes {
              type
              relatedIssue { identifier }
            }
          }
        }
      }
    }
  }
}
"""


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def resolve_db_path(cli_db: str | None) -> Path:
    if cli_db and cli_db.strip():
        return Path(cli_db).expanduser()
    env_db = os.environ.get("COMMANDDESK_DB_PATH", "").strip()
    if env_db:
        return Path(env_db).expanduser()
    if sys.platform == "darwin":
        base = Path.home() / "Library" / "Application Support"
    else:
        base = Path(os.environ.get("XDG_DATA_HOME", Path.home() / ".local" / "share"))
    return base / "com.reboot.commanddesk" / "commanddesk.db"


def map_linear_state(state_name: str, state_type: str = "") -> str:
    normalized = state_name.strip().lower().replace("-", " ").replace("_", " ")
    direct = {
        "backlog": "backlog",
        "triage": "backlog",
        "todo": "todo",
        "unstarted": "todo",
        "in progress": "in_progress",
        "started": "in_progress",
        "in review": "in_review",
        "blocked": "blocked",
        "done": "done",
        "completed": "done",
        "canceled": "canceled",
        "cancelled": "canceled",
    }
    if normalized in direct:
        return direct[normalized]
    type_map = {
        "backlog": "backlog",
        "unstarted": "todo",
        "started": "in_progress",
        "completed": "done",
        "canceled": "canceled",
    }
    return type_map.get(state_type.strip().lower(), "todo")


def post_json(url: str, body: dict[str, Any], headers: dict[str, str]) -> dict[str, Any]:
    encoded = json.dumps(body).encode("utf-8")
    req = urllib.request.Request(url, data=encoded, headers=headers, method="POST")
    try:
        with urllib.request.urlopen(req, timeout=30) as resp:
            return json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:
        detail = exc.read().decode("utf-8", errors="replace")[:300]
        raise RuntimeError(f"HTTP {exc.code} from {url}: {detail}") from exc


def normalize_graphql_issue(node: dict[str, Any], default_proj: str) -> dict[str, Any]:
    state_obj = node.get("state") or {}
    proj_obj = node.get("project") or {}
    cycle_obj = node.get("cycle") or {}
    parent_obj = node.get("parent") or {}
    label_nodes = (node.get("labels") or {}).get("nodes") or []
    rel_nodes = (node.get("relations") or {}).get("nodes") or []
    blocked_by = [
        r["relatedIssue"]["identifier"]
        for r in rel_nodes
        if r.get("type") == "blocked_by" and (r.get("relatedIssue") or {}).get("identifier")
    ]
    labels = [lbl["name"] for lbl in label_nodes if lbl.get("name")]
    return {
        "id": node.get("id") or f"iss-{uuid.uuid4().hex[:8]}",
        "identifier": node["identifier"],
        "project_key": proj_obj.get("name") or default_proj,
        "milestone_name": cycle_obj.get("name") or (
            f"Sprint {cycle_obj['number']}" if cycle_obj.get("number") else None
        ),
        "parent_identifier": parent_obj.get("identifier"),
        "title": node.get("title", ""),
        "description": node.get("description") or "",
        "state": map_linear_state(state_obj.get("name", ""), state_obj.get("type", "")),
        "priority": int(node.get("priority") or 0),
        "needs_user_input": "user input" in [l.lower() for l in labels],
        "labels": labels,
        "blocked_by": blocked_by,
        "created_at": node.get("createdAt") or utc_now_iso(),
        "updated_at": node.get("updatedAt") or utc_now_iso(),
    }


def normalize_graphql_payload(gql_resp: dict[str, Any], team_key: str) -> dict[str, Any]:
    teams = ((gql_resp.get("data") or {}).get("teams") or {}).get("nodes") or []
    if not teams:
        raise RuntimeError(f"Linear team '{team_key}' not found in GraphQL response")
    team = teams[0]
    proj_nodes = (team.get("projects") or {}).get("nodes") or []
    projects = [
        {
            "id": p.get("id") or f"proj-{i}",
            "key": p.get("name", f"P-{team_key}-{i}")[:12],
            "name": p.get("name", f"Project {i}"),
            "description": p.get("description") or "",
            "color": p.get("color") or "#5E6AD2",
            "status": "active",
            "sort_order": i + 1,
        }
        for i, p in enumerate(proj_nodes)
    ]
    default_proj = projects[0]["key"] if projects else f"P-{team_key}-1"
    cycles = (team.get("cycles") or {}).get("nodes") or []
    milestones = [
        {
            "id": c.get("id") or f"ms-{i}",
            "project_key": default_proj,
            "sprint_number": int(c.get("number") or i + 1),
            "name": c.get("name") or f"Sprint {c.get('number') or i + 1}",
            "start_date": str(c.get("startsAt", utc_now_iso()))[:10],
            "target_date": str(c.get("endsAt", utc_now_iso()))[:10],
            "status": "active" if i == 0 else "planned",
            "description": "",
        }
        for i, c in enumerate(cycles)
    ]
    raw_issues = (team.get("issues") or {}).get("nodes") or []
    issues = [normalize_graphql_issue(n, default_proj) for n in raw_issues]
    return {
        "team": {"id": team.get("id", ""), "key": team.get("key", team_key), "name": team.get("name", team_key)},
        "projects": projects,
        "milestones": milestones,
        "labels": [],
        "issues": issues,
    }


def fetch_from_linear_api(team_key: str) -> dict[str, Any]:
    api_key = os.environ.get("LINEAR_API_KEY", "").strip()
    if not api_key:
        raise ValueError("LINEAR_API_KEY environment variable is required for --api-key")
    headers = {
        "Content-Type": "application/json",
        "Authorization": api_key,
    }
    resp = post_json(
        LINEAR_GRAPHQL_URL,
        {"query": LINEAR_READ_QUERY, "variables": {"teamKey": team_key}},
        headers,
    )
    if resp.get("errors"):
        raise RuntimeError(f"Linear GraphQL error: {resp['errors']}")
    return normalize_graphql_payload(resp, team_key)


def fetch_from_composio(team_key: str) -> dict[str, Any]:
    api_key = os.environ.get("COMPOSIO_API_KEY", "").strip()
    if not api_key:
        raise ValueError("COMPOSIO_API_KEY environment variable is required for --composio")
    headers = {
        "Content-Type": "application/json",
        "x-api-key": api_key,
    }
    body = {
        "input": {
            "query": LINEAR_READ_QUERY,
            "variables": json.dumps({"teamKey": team_key}),
        }
    }
    resp = post_json(COMPOSIO_ACTION_URL, body, headers)
    gql_data = resp.get("data") or resp.get("response_data") or resp
    return normalize_graphql_payload(gql_data, team_key)


def ensure_schema_if_needed(conn: sqlite3.Connection) -> None:
    row = conn.execute(
        "SELECT name FROM sqlite_master WHERE type='table' AND name='workspaces'"
    ).fetchone()
    if row is not None:
        return
    migration_path = Path(__file__).resolve().parent.parent / "src-tauri" / "migrations" / "001_init.sql"
    if not migration_path.exists():
        raise FileNotFoundError(f"Database has no schema and migration not found at {migration_path}")
    conn.executescript(migration_path.read_text(encoding="utf-8"))


def ensure_workspace(conn: sqlite3.Connection, ts: str) -> str:
    row = conn.execute("SELECT id FROM workspaces LIMIT 1").fetchone()
    if row:
        return row[0]
    ws_id = "ws-default"
    conn.execute(
        "INSERT INTO workspaces (id, slug, name, issue_prefix, next_issue_num, scanner_paused, outbound_paused, created_at) "
        "VALUES (?, 'commanddesk', 'CommandDesk', 'CD', 1, 0, 0, ?)",
        (ws_id, ts),
    )
    return ws_id


def upsert_projects(
    conn: sqlite3.Connection, ws_id: str, projects: list[dict[str, Any]], ts: str
) -> dict[str, str]:
    key_to_id: dict[str, str] = {}
    for idx, proj in enumerate(projects):
        key = proj["key"]
        existing = conn.execute("SELECT id FROM projects WHERE key = ?", (key,)).fetchone()
        proj_id = existing[0] if existing else (proj.get("id") or f"proj-{uuid.uuid4().hex[:8]}")
        conn.execute(
            "INSERT INTO projects (id, workspace_id, key, name, description, color, status, sort_order, created_at, updated_at) "
            "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) "
            "ON CONFLICT(key) DO UPDATE SET name=excluded.name, description=excluded.description, "
            "color=excluded.color, status=excluded.status, updated_at=excluded.updated_at",
            (
                proj_id,
                ws_id,
                key,
                proj["name"],
                proj.get("description", ""),
                proj.get("color", "#5E6AD2"),
                proj.get("status", "active"),
                int(proj.get("sort_order", idx + 1)),
                ts,
                ts,
            ),
        )
        key_to_id[key] = proj_id
    return key_to_id


def upsert_milestones(
    conn: sqlite3.Connection,
    milestones: list[dict[str, Any]],
    proj_map: dict[str, str],
    ts: str,
) -> dict[str, str]:
    name_to_id: dict[str, str] = {}
    default_proj = next(iter(proj_map.values()))
    for idx, ms in enumerate(milestones):
        proj_id = proj_map.get(ms.get("project_key", ""), default_proj)
        existing = conn.execute(
            "SELECT id FROM milestones WHERE project_id = ? AND name = ?",
            (proj_id, ms["name"]),
        ).fetchone()
        ms_id = existing[0] if existing else (ms.get("id") or f"ms-{uuid.uuid4().hex[:8]}")
        if existing:
            conn.execute(
                "UPDATE milestones SET start_date=?, target_date=?, status=?, description=?, updated_at=? WHERE id=?",
                (ms["start_date"], ms["target_date"], ms.get("status", "planned"), ms.get("description", ""), ts, ms_id),
            )
        else:
            conn.execute(
                "INSERT INTO milestones (id, project_id, sprint_number, name, start_date, target_date, status, description, created_at, updated_at) "
                "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                (
                    ms_id,
                    proj_id,
                    int(ms.get("sprint_number", idx + 1)),
                    ms["name"],
                    ms["start_date"],
                    ms["target_date"],
                    ms.get("status", "planned"),
                    ms.get("description", ""),
                    ts,
                    ts,
                ),
            )
        name_to_id[ms["name"]] = ms_id
    return name_to_id


def upsert_labels(
    conn: sqlite3.Connection, ws_id: str, labels: list[dict[str, Any]], ts: str
) -> dict[str, str]:
    name_to_id: dict[str, str] = {}
    for lbl in labels:
        name = lbl["name"]
        existing = conn.execute("SELECT id FROM labels WHERE name = ?", (name,)).fetchone()
        lbl_id = existing[0] if existing else f"lbl-{uuid.uuid4().hex[:8]}"
        conn.execute(
            "INSERT OR IGNORE INTO labels (id, workspace_id, name, color, created_at) VALUES (?, ?, ?, ?, ?)",
            (lbl_id, ws_id, name, lbl.get("color", "#6366F1"), ts),
        )
        name_to_id[name] = lbl_id
    return name_to_id


def upsert_issues_and_links(
    conn: sqlite3.Connection,
    ws_id: str,
    issues: list[dict[str, Any]],
    proj_map: dict[str, str],
    ms_map: dict[str, str],
    lbl_map: dict[str, str],
    ts: str,
) -> tuple[int, int]:
    ident_to_id: dict[str, str] = {}
    default_proj = next(iter(proj_map.values()))
    for idx, iss in enumerate(issues):
        ident = iss["identifier"]
        existing = conn.execute("SELECT id FROM issues WHERE identifier = ?", (ident,)).fetchone()
        iss_id = existing[0] if existing else (iss.get("id") or f"iss-{uuid.uuid4().hex[:8]}")
        ident_to_id[ident] = iss_id
        proj_id = proj_map.get(iss.get("project_key", ""), default_proj)
        ms_id = ms_map.get(iss.get("milestone_name") or "")
        conn.execute(
            "INSERT INTO issues (id, identifier, project_id, milestone_id, parent_id, title, description_md, "
            "state, priority, needs_user_input, sort_order, created_at, updated_at) "
            "VALUES (?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?) "
            "ON CONFLICT(identifier) DO UPDATE SET project_id=excluded.project_id, milestone_id=excluded.milestone_id, "
            "title=excluded.title, description_md=excluded.description_md, state=excluded.state, "
            "priority=excluded.priority, needs_user_input=excluded.needs_user_input, updated_at=excluded.updated_at",
            (
                iss_id,
                ident,
                proj_id,
                ms_id,
                iss["title"],
                iss.get("description", ""),
                iss.get("state", "todo"),
                int(iss.get("priority", 0)),
                1 if iss.get("needs_user_input") else 0,
                float(idx + 1),
                iss.get("created_at", ts),
                iss.get("updated_at", ts),
            ),
        )
    rel_count = link_parents_labels_relations(conn, ws_id, issues, ident_to_id, lbl_map, ts)
    return len(issues), rel_count


def link_parents_labels_relations(
    conn: sqlite3.Connection,
    ws_id: str,
    issues: list[dict[str, Any]],
    ident_to_id: dict[str, str],
    lbl_map: dict[str, str],
    ts: str,
) -> int:
    rel_count = 0
    for iss in issues:
        iss_id = ident_to_id[iss["identifier"]]
        parent_ident = iss.get("parent_identifier")
        if parent_ident and parent_ident in ident_to_id:
            conn.execute("UPDATE issues SET parent_id = ? WHERE id = ?", (ident_to_id[parent_ident], iss_id))
        for lname in iss.get("labels") or []:
            if lname not in lbl_map:
                new_id = f"lbl-{uuid.uuid4().hex[:8]}"
                conn.execute(
                    "INSERT OR IGNORE INTO labels (id, workspace_id, name, color, created_at) VALUES (?, ?, ?, '#6366F1', ?)",
                    (new_id, ws_id, lname, ts),
                )
                row = conn.execute("SELECT id FROM labels WHERE name = ?", (lname,)).fetchone()
                lbl_map[lname] = row[0] if row else new_id
            conn.execute("INSERT OR IGNORE INTO issue_labels (issue_id, label_id) VALUES (?, ?)", (iss_id, lbl_map[lname]))
        for blocker_ident in iss.get("blocked_by") or []:
            if blocker_ident in ident_to_id:
                conn.execute(
                    "INSERT OR IGNORE INTO issue_relations (id, issue_id, related_issue_id, relation_type, created_at) "
                    "VALUES (?, ?, ?, 'blocked_by', ?)",
                    (f"rel-{uuid.uuid4().hex[:8]}", iss_id, ident_to_id[blocker_ident], ts),
                )
                rel_count += 1
    return rel_count


def import_to_sqlite(payload: dict[str, Any], db_path: Path) -> dict[str, Any]:
    db_path.parent.mkdir(parents=True, exist_ok=True)
    ts = utc_now_iso()
    conn = sqlite3.connect(str(db_path))
    try:
        conn.execute("PRAGMA foreign_keys = ON;")
        ensure_schema_if_needed(conn)
        ws_id = ensure_workspace(conn, ts)
        proj_map = upsert_projects(conn, ws_id, payload.get("projects") or [], ts)
        ms_map = upsert_milestones(conn, payload.get("milestones") or [], proj_map, ts)
        lbl_map = upsert_labels(conn, ws_id, payload.get("labels") or [], ts)
        issue_count, rel_count = upsert_issues_and_links(
            conn, ws_id, payload.get("issues") or [], proj_map, ms_map, lbl_map, ts
        )
        conn.commit()
    finally:
        conn.close()
    return {
        "target": str(db_path),
        "projects": len(proj_map),
        "milestones": len(ms_map),
        "labels": len(lbl_map),
        "issues": issue_count,
        "relations": rel_count,
    }


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Import Linear issues into CommandDesk")
    src = parser.add_mutually_exclusive_group(required=True)
    src.add_argument("--json", dest="json_path", help="Path to exported Linear JSON fixture")
    src.add_argument("--composio", action="store_true", help="Fetch via COMPOSIO_API_KEY (read-only)")
    src.add_argument("--api-key", action="store_true", help="Fetch via LINEAR_API_KEY (read-only)")
    parser.add_argument("--team", default="MAI", help="Linear team key (default: MAI)")
    parser.add_argument("--db", dest="db_path", help="Target SQLite DB path")
    parser.add_argument("--http", dest="http_url", help="POST payload to HTTP endpoint instead of SQLite")
    return parser.parse_args()


def main() -> int:
    args = parse_args()
    if args.json_path:
        payload = json.loads(Path(args.json_path).read_text(encoding="utf-8"))
    elif args.composio:
        payload = fetch_from_composio(args.team)
    else:
        payload = fetch_from_linear_api(args.team)

    if args.http_url:
        result = post_json(args.http_url, payload, {"Content-Type": "application/json"})
    else:
        result = import_to_sqlite(payload, resolve_db_path(args.db_path))

    print(json.dumps(result, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
