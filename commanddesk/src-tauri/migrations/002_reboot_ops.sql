CREATE TABLE IF NOT EXISTS reboot_sop_gates (
  id TEXT PRIMARY KEY,
  client_key TEXT NOT NULL,
  sop_kind TEXT NOT NULL CHECK (sop_kind IN ('ads', 'seo')),
  stage_key TEXT NOT NULL,
  stage_order INTEGER NOT NULL,
  title TEXT NOT NULL,
  status TEXT NOT NULL CHECK (
    status IN ('locked', 'ready_readonly', 'running_readonly', 'awaiting_gate', 'approved', 'blocked')
  ),
  hard_stop_reason TEXT NOT NULL DEFAULT '',
  packet_json TEXT NOT NULL DEFAULT '{}',
  decided_by TEXT,
  decided_at TEXT,
  updated_at TEXT NOT NULL,
  UNIQUE(client_key, sop_kind, stage_key)
);

CREATE TABLE IF NOT EXISTS reboot_sop_runs (
  id TEXT PRIMARY KEY,
  client_key TEXT NOT NULL,
  sop_kind TEXT NOT NULL CHECK (sop_kind IN ('ads', 'seo')),
  stage_key TEXT NOT NULL,
  mode TEXT NOT NULL DEFAULT 'readonly',
  status TEXT NOT NULL,
  summary TEXT NOT NULL DEFAULT '',
  output_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS reboot_local_decisions (
  id TEXT PRIMARY KEY,
  approval_id TEXT NOT NULL,
  action_hash TEXT NOT NULL,
  verdict TEXT NOT NULL CHECK (verdict IN ('approve', 'decline')),
  reason TEXT,
  decided_by TEXT NOT NULL,
  decided_at TEXT NOT NULL,
  mode TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS reboot_checkpoints (
  id TEXT PRIMARY KEY,
  client_key TEXT NOT NULL,
  sop_kind TEXT NOT NULL CHECK (sop_kind IN ('ads', 'seo')),
  checkpoint_key TEXT NOT NULL,
  checkpoint_order INTEGER NOT NULL DEFAULT 0,
  label TEXT NOT NULL,
  target_date TEXT NOT NULL,
  captured INTEGER NOT NULL DEFAULT 0,
  measures_captured INTEGER NOT NULL DEFAULT 0,
  measures_total INTEGER NOT NULL DEFAULT 8,
  metrics_json TEXT NOT NULL DEFAULT '{}',
  updated_at TEXT NOT NULL,
  UNIQUE(client_key, sop_kind, checkpoint_key)
);

CREATE TABLE IF NOT EXISTS reboot_client_chat (
  id TEXT PRIMARY KEY,
  client_key TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
  body_md TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_reboot_sop_gates_client ON reboot_sop_gates(client_key, sop_kind, stage_order);
CREATE INDEX IF NOT EXISTS idx_reboot_sop_runs_client ON reboot_sop_runs(client_key, sop_kind, created_at);
CREATE INDEX IF NOT EXISTS idx_reboot_local_decisions_approval ON reboot_local_decisions(approval_id);
CREATE INDEX IF NOT EXISTS idx_reboot_checkpoints_client ON reboot_checkpoints(client_key, sop_kind, checkpoint_order);
CREATE INDEX IF NOT EXISTS idx_reboot_client_chat_client ON reboot_client_chat(client_key, created_at);
