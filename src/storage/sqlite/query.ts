import { getDb } from './connection.js';
import type { NormalizedEvent } from '../../adapters/claude-code/types.js';
import type { SessionSummary, EventSubtreeResult, TokenSummary } from './types.js';

/**
 * 列出所有 session，按 started_at 降序。每个 session 含 event_count。
 */
export function listSessions(): SessionSummary[] {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT s.id, s.agent, s.agent_version, s.model, s.started_at, s.ended_at, s.goal,
              (SELECT COUNT(*) FROM event e WHERE e.session_id = s.id) AS event_count
       FROM session s
       ORDER BY s.started_at DESC, s.id ASC`
    )
    .all() as Array<{
    id: string;
    agent: string;
    agent_version: string;
    model: string;
    started_at: string;
    ended_at: string | null;
    goal: string | null;
    event_count: number;
  }>;

  return rows.map(r => ({
    id: r.id,
    agent: r.agent,
    agent_version: r.agent_version,
    model: r.model,
    started_at: r.started_at,
    ended_at: r.ended_at ?? undefined,
    goal: r.goal ?? undefined,
    event_count: r.event_count
  }));
}

type EventRow = {
  event_id: string;
  timestamp: string;
  type: string;
  outcome: 'success' | 'failure' | 'cancelled';
  parent_event_id: string | null;
  action_id: string | null;
  decision_id: string | null;
  payload_json: string;
  tokens_json: string | null;
};

function rowToNormalizedEvent(r: EventRow): NormalizedEvent {
  const evt: NormalizedEvent = {
    id: r.event_id,
    timestamp: r.timestamp,
    type: r.type,
    outcome: r.outcome
  };
  const payload = JSON.parse(r.payload_json) as Record<string, unknown>;
  if (Object.keys(payload).length > 0) {
    evt.payload = payload;
  }
  if (r.parent_event_id) evt.parent_event_id = r.parent_event_id;
  if (r.action_id) evt.action_id = r.action_id;
  if (r.decision_id) evt.decision_id = r.decision_id;
  if (r.tokens_json) {
    evt.tokens = JSON.parse(r.tokens_json) as NormalizedEvent['tokens'];
  }
  return evt;
}

/**
 * 获取 session 的全部事件，按 timestamp 升序。
 * payload 从 payload_json 解析，tokens 从 tokens_json 解析。
 */
export function getSessionEvents(sessionId: string): NormalizedEvent[] {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT event_id, timestamp, type, outcome, parent_event_id, action_id, decision_id,
              payload_json, tokens_json
       FROM event
       WHERE session_id = ?
       ORDER BY timestamp ASC`
    )
    .all(sessionId) as EventRow[];

  return rows.map(rowToNormalizedEvent);
}

/**
 * 按 timestamp 范围查询事件（inclusive）。利用 idx_event_session_time。
 */
export function queryEventsByTimeRange(
  sessionId: string,
  from: string,
  to: string
): NormalizedEvent[] {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT event_id, timestamp, type, outcome, parent_event_id, action_id, decision_id,
              payload_json, tokens_json
       FROM event
       WHERE session_id = ? AND timestamp >= ? AND timestamp <= ?
       ORDER BY timestamp ASC`
    )
    .all(sessionId, from, to) as EventRow[];

  return rows.map(rowToNormalizedEvent);
}

/**
 * 按事件类型过滤（OR 语义）。利用 idx_event_session_type。
 */
export function queryEventsByType(sessionId: string, types: string[]): NormalizedEvent[] {
  if (types.length === 0) return [];
  const db = getDb();
  const placeholders = types.map(() => '?').join(',');
  const rows = db
    .prepare(
      `SELECT event_id, timestamp, type, outcome, parent_event_id, action_id, decision_id,
              payload_json, tokens_json
       FROM event
       WHERE session_id = ? AND type IN (${placeholders})
       ORDER BY timestamp ASC`
    )
    .all(sessionId, ...types) as EventRow[];

  return rows.map(rowToNormalizedEvent);
}

/**
 * 按 outcome 过滤（OR 语义）。
 */
export function queryEventsByOutcome(sessionId: string, outcomes: string[]): NormalizedEvent[] {
  if (outcomes.length === 0) return [];
  const db = getDb();
  const placeholders = outcomes.map(() => '?').join(',');
  const rows = db
    .prepare(
      `SELECT event_id, timestamp, type, outcome, parent_event_id, action_id, decision_id,
              payload_json, tokens_json
       FROM event
       WHERE session_id = ? AND outcome IN (${placeholders})
       ORDER BY timestamp ASC`
    )
    .all(sessionId, ...outcomes) as EventRow[];

  return rows.map(rowToNormalizedEvent);
}

/**
 * 获取指定事件及其所有后代（传递性，via parent_event_id），递归 CTE。
 * 返回 { root, descendants }，descendants 不含 root。
 * 根事件不存在时抛 Error('Event not found: ...')。
 */
export function getEventSubtree(sessionId: string, eventId: string): EventSubtreeResult {
  const db = getDb();
  const rows = db
    .prepare(
      `WITH RECURSIVE subtree AS (
         SELECT event_id, timestamp, type, outcome, parent_event_id, action_id, decision_id,
                payload_json, tokens_json, 0 AS depth
         FROM event
         WHERE session_id = ? AND event_id = ?
         UNION ALL
         SELECT e.event_id, e.timestamp, e.type, e.outcome, e.parent_event_id, e.action_id,
                e.decision_id, e.payload_json, e.tokens_json, s.depth + 1
         FROM event e
         JOIN subtree s ON e.session_id = ? AND e.parent_event_id = s.event_id
       )
       SELECT event_id, timestamp, type, outcome, parent_event_id, action_id, decision_id,
              payload_json, tokens_json
       FROM subtree
       ORDER BY timestamp ASC`
    )
    .all(sessionId, eventId, sessionId) as EventRow[];

  if (rows.length === 0) {
    throw new Error(`Event not found: session=${sessionId} event=${eventId}`);
  }

  const rootRow = rows.find(r => r.event_id === eventId)!;
  const root = rowToNormalizedEvent(rootRow);
  const descendants = rows.filter(r => r.event_id !== eventId).map(rowToNormalizedEvent);

  return { root, descendants };
}

/**
 * 聚合 session 内所有 llm_call 事件的 tokens。
 * 从 tokens_json 提取字段求和。无 llm_call 或 session 不存在时返回全 0。
 */
export function getSessionTokenSummary(sessionId: string): TokenSummary {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT tokens_json
       FROM event
       WHERE session_id = ? AND type = 'llm_call' AND tokens_json IS NOT NULL`
    )
    .all(sessionId) as Array<{ tokens_json: string }>;

  const summary: TokenSummary = {
    total_input: 0,
    total_output: 0,
    total_cache_read: 0,
    total_cache_write: 0,
    total_cost_usd: 0
  };

  for (const row of rows) {
    const tokens = JSON.parse(row.tokens_json) as {
      input: number;
      output: number;
      cache_read?: number;
      cache_write?: number;
      cost_usd?: number;
    };
    summary.total_input += tokens.input ?? 0;
    summary.total_output += tokens.output ?? 0;
    summary.total_cache_read += tokens.cache_read ?? 0;
    summary.total_cache_write += tokens.cache_write ?? 0;
    summary.total_cost_usd += tokens.cost_usd ?? 0;
  }

  return summary;
}
