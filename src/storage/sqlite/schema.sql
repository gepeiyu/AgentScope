-- src/storage/sqlite/schema.sql
-- Agent Replay SQLite Schema v0.1.0
-- 四张主表 + 5 个索引，全部 CREATE IF NOT EXISTS（无迁移工具）

-- Session 表：一个 agent-replay.json 文档对应一行
CREATE TABLE IF NOT EXISTS session (
  id TEXT PRIMARY KEY,
  agent TEXT NOT NULL,
  agent_version TEXT NOT NULL,
  model TEXT NOT NULL,
  started_at TEXT NOT NULL,
  ended_at TEXT,
  goal TEXT,
  document_hash TEXT NOT NULL
);

-- Event 表：复合主键 (session_id, event_id)，支持多 session 共存
-- payload 双存储：payload_json 完整 + payload_path/command/url 索引列
-- parent_event_id 邻接表，自引用同 session 内事件
CREATE TABLE IF NOT EXISTS event (
  session_id TEXT NOT NULL,
  event_id TEXT NOT NULL,
  timestamp TEXT NOT NULL,
  type TEXT NOT NULL,
  outcome TEXT NOT NULL CHECK (outcome IN ('success', 'failure', 'cancelled')),
  parent_event_id TEXT,
  action_id TEXT,
  decision_id TEXT,
  payload_json TEXT NOT NULL,
  payload_path TEXT,
  payload_command TEXT,
  payload_url TEXT,
  tokens_json TEXT,
  PRIMARY KEY (session_id, event_id),
  FOREIGN KEY (session_id) REFERENCES session(id) ON DELETE CASCADE,
  FOREIGN KEY (session_id, parent_event_id) REFERENCES event(session_id, event_id) ON DELETE CASCADE
);

-- Action 表：复合主键 (session_id, action_id)
CREATE TABLE IF NOT EXISTS action (
  session_id TEXT NOT NULL,
  action_id TEXT NOT NULL,
  type TEXT NOT NULL,
  decision_id TEXT,
  PRIMARY KEY (session_id, action_id),
  FOREIGN KEY (session_id) REFERENCES session(id) ON DELETE CASCADE
);

-- Decision 表：复合主键 (session_id, decision_id)
CREATE TABLE IF NOT EXISTS decision (
  session_id TEXT NOT NULL,
  decision_id TEXT NOT NULL,
  chosen TEXT NOT NULL,
  rejected_json TEXT,
  rationale TEXT,
  timestamp TEXT,
  PRIMARY KEY (session_id, decision_id),
  FOREIGN KEY (session_id) REFERENCES session(id) ON DELETE CASCADE
);

-- 索引：覆盖核心查询场景
CREATE INDEX IF NOT EXISTS idx_event_session_time ON event(session_id, timestamp);
CREATE INDEX IF NOT EXISTS idx_event_session_type ON event(session_id, type);
CREATE INDEX IF NOT EXISTS idx_event_parent ON event(session_id, parent_event_id);
CREATE INDEX IF NOT EXISTS idx_action_session ON action(session_id);
CREATE INDEX IF NOT EXISTS idx_decision_session ON decision(session_id);
