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
       ORDER BY s.started_at DESC`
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
    .all(sessionId) as Array<{
    event_id: string;
    timestamp: string;
    type: string;
    outcome: 'success' | 'failure' | 'cancelled';
    parent_event_id: string | null;
    action_id: string | null;
    decision_id: string | null;
    payload_json: string;
    tokens_json: string | null;
  }>;

  return rows.map(r => {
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
  });
}

// 以下函数在后续 task 实现，先占位导出避免编译错误
export function queryEventsByTimeRange(
  _sessionId: string,
  _from: string,
  _to: string
): NormalizedEvent[] {
  throw new Error('Not implemented: queryEventsByTimeRange');
}

export function queryEventsByType(_sessionId: string, _types: string[]): NormalizedEvent[] {
  throw new Error('Not implemented: queryEventsByType');
}

export function queryEventsByOutcome(_sessionId: string, _outcomes: string[]): NormalizedEvent[] {
  throw new Error('Not implemented: queryEventsByOutcome');
}

export function getEventSubtree(_sessionId: string, _eventId: string): EventSubtreeResult {
  throw new Error('Not implemented: getEventSubtree');
}

export function getSessionTokenSummary(_sessionId: string): TokenSummary {
  throw new Error('Not implemented: getSessionTokenSummary');
}
