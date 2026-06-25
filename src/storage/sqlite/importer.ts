// src/storage/sqlite/importer.ts
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { getDb } from './connection.js';
import { validateDocument } from '../../validator/index.js';
import type { ValidationError } from '../../validator/types.js';
import type { NormalizedEvent, SessionState } from '../../adapters/claude-code/types.js';
import type { ImportResult, ImportBatchResult } from './types.js';

/**
 * 从 payload 提取索引列。
 * 规则：
 * - read_file/edit_file → payload_path = payload.path
 * - run_test → payload_command = payload.command
 * - open_browser → payload_url = payload.url
 * - call_api → payload_url = payload.endpoint
 * - 其他（含 ext:*） → 全 null
 */
function extractPayloadIndex(
  type: string,
  payload: Record<string, unknown> | undefined
): { payload_path: string | null; payload_command: string | null; payload_url: string | null } {
  if (!payload) {
    return { payload_path: null, payload_command: null, payload_url: null };
  }
  switch (type) {
    case 'read_file':
    case 'edit_file':
      return {
        payload_path: typeof payload.path === 'string' ? payload.path : null,
        payload_command: null,
        payload_url: null
      };
    case 'run_test':
      return {
        payload_path: null,
        payload_command: typeof payload.command === 'string' ? payload.command : null,
        payload_url: null
      };
    case 'open_browser':
      return {
        payload_path: null,
        payload_command: null,
        payload_url: typeof payload.url === 'string' ? payload.url : null
      };
    case 'call_api':
      return {
        payload_path: null,
        payload_command: null,
        payload_url: typeof payload.endpoint === 'string' ? payload.endpoint : null
      };
    default:
      return { payload_path: null, payload_command: null, payload_url: null };
  }
}

/**
 * 计算文档的 canonical JSON SHA-256。
 * canonical JSON：JSON.stringify with sorted keys（保证跨平台一致）。
 */
function computeDocumentHash(doc: unknown): string {
  const canonical = stableStringify(doc);
  return createHash('sha256').update(canonical).digest('hex');
}

/**
 * 稳定 JSON 序列化：对象 key 按字典序排序，递归处理嵌套。
 */
function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return '[' + value.map(stableStringify).join(',') + ']';
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return '{' + keys.map(k => JSON.stringify(k) + ':' + stableStringify(obj[k])).join(',') + '}';
}

/**
 * 导入单个 agent-replay.json 文档。
 * Result 模式：成功/失败都返回对象，不抛异常。
 */
export function importDocument(filePath: string): ImportResult {
  // 1. 读取文件
  let rawContent: string;
  try {
    rawContent = readFileSync(filePath, 'utf8');
  } catch (e) {
    return {
      ok: false,
      code: 'IO_ERROR',
      message: `Failed to read file: ${filePath}: ${(e as Error).message}`
    };
  }

  // 2. JSON.parse
  let doc: unknown;
  try {
    doc = JSON.parse(rawContent);
  } catch (e) {
    return {
      ok: false,
      code: 'PARSE_ERROR',
      message: `Failed to parse JSON: ${filePath}: ${(e as Error).message}`
    };
  }

  // 3. ajv 校验（复用 #1）
  const errors: ValidationError[] = validateDocument(doc);
  if (errors.length > 0) {
    return {
      ok: false,
      code: 'VALIDATION_ERROR',
      message: `Schema validation failed: ${errors.map(e => `${e.code} at ${e.path}`).join('; ')}`,
      details: errors
    };
  }

  const validDoc = doc as {
    schema_version: string;
    session: SessionState;
    events: NormalizedEvent[];
    actions?: Array<{ id: string; type: string; event_ids: string[]; decision_id?: string }>;
    decisions?: Array<{
      id: string;
      chosen: string;
      rejected?: string[];
      rationale?: string;
      timestamp?: string;
    }>;
  };

  // 4. 计算 document_hash
  const documentHash = computeDocumentHash(doc);

  // 5. 幂等检查
  const db = getDb();
  const existing = db
    .prepare('SELECT document_hash FROM session WHERE id = ?')
    .get(validDoc.session.id) as { document_hash: string } | undefined;

  if (existing) {
    if (existing.document_hash === documentHash) {
      return {
        ok: true,
        imported: false,
        sessionId: validDoc.session.id,
        skipped: true
      };
    } else {
      return {
        ok: false,
        code: 'HASH_MISMATCH',
        message: `Session ${validDoc.session.id} exists with different content (existing hash ${existing.document_hash}, new hash ${documentHash})`
      };
    }
  }

  // 6. 事务封装：单文档全部在一个事务
  const insertSession = db.prepare(`
    INSERT INTO session (id, agent, agent_version, model, started_at, ended_at, goal, document_hash)
    VALUES (@id, @agent, @agent_version, @model, @started_at, @ended_at, @goal, @document_hash)
  `);
  const insertEvent = db.prepare(`
    INSERT INTO event (session_id, event_id, timestamp, type, outcome, parent_event_id, action_id, decision_id, payload_json, payload_path, payload_command, payload_url, tokens_json)
    VALUES (@session_id, @event_id, @timestamp, @type, @outcome, @parent_event_id, @action_id, @decision_id, @payload_json, @payload_path, @payload_command, @payload_url, @tokens_json)
  `);
  const insertAction = db.prepare(`
    INSERT INTO action (session_id, action_id, type, decision_id)
    VALUES (@session_id, @action_id, @type, @decision_id)
  `);
  const insertDecision = db.prepare(`
    INSERT INTO decision (session_id, decision_id, chosen, rejected_json, rationale, timestamp)
    VALUES (@session_id, @decision_id, @chosen, @rejected_json, @rationale, @timestamp)
  `);

  const doImport = db.transaction(() => {
    // 延迟 FK 检查到 COMMIT 时，允许事件按任意顺序插入（child 可先于 parent）
    db.pragma('defer_foreign_keys = ON');
    // 6a. session
    insertSession.run({
      id: validDoc.session.id,
      agent: validDoc.session.agent,
      agent_version: validDoc.session.agent_version,
      model: validDoc.session.model,
      started_at: validDoc.session.started_at,
      ended_at: validDoc.session.ended_at ?? null,
      goal: validDoc.session.goal ?? null,
      document_hash: documentHash
    });

    // 6b. events
    for (const evt of validDoc.events) {
      const idx = extractPayloadIndex(evt.type, evt.payload);
      insertEvent.run({
        session_id: validDoc.session.id,
        event_id: evt.id,
        timestamp: evt.timestamp,
        type: evt.type,
        outcome: evt.outcome,
        parent_event_id: evt.parent_event_id ?? null,
        action_id: evt.action_id ?? null,
        decision_id: evt.decision_id ?? null,
        payload_json: JSON.stringify(evt.payload ?? {}),
        payload_path: idx.payload_path,
        payload_command: idx.payload_command,
        payload_url: idx.payload_url,
        tokens_json: evt.tokens ? JSON.stringify(evt.tokens) : null
      });
    }

    // 6c. actions
    if (validDoc.actions) {
      for (const action of validDoc.actions) {
        insertAction.run({
          session_id: validDoc.session.id,
          action_id: action.id,
          type: action.type,
          decision_id: action.decision_id ?? null
        });
      }
    }

    // 6d. decisions
    if (validDoc.decisions) {
      for (const decision of validDoc.decisions) {
        insertDecision.run({
          session_id: validDoc.session.id,
          decision_id: decision.id,
          chosen: decision.chosen,
          rejected_json: decision.rejected ? JSON.stringify(decision.rejected) : null,
          rationale: decision.rationale ?? null,
          timestamp: decision.timestamp ?? null
        });
      }
    }
  });

  try {
    doImport();
  } catch (e) {
    // 事务已自动回滚
    return {
      ok: false,
      code: 'IO_ERROR',
      message: `Transaction failed (rolled back): ${(e as Error).message}`
    };
  }

  return {
    ok: true,
    imported: true,
    sessionId: validDoc.session.id
  };
}

/**
 * 批量导入多个文档。每个文件独立导入，失败不影响后续。
 */
export function importBatch(filePaths: string[]): ImportBatchResult {
  const results: ImportResult[] = [];
  let success = 0;
  let skipped = 0;
  let failed = 0;

  for (const fp of filePaths) {
    const r = importDocument(fp);
    results.push(r);
    if (!r.ok) {
      failed++;
    } else if (r.skipped) {
      skipped++;
    } else {
      success++;
    }
  }

  return {
    results,
    summary: { success, skipped, failed }
  };
}
