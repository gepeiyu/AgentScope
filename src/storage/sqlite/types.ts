import type { SessionState, NormalizedEvent } from '../../adapters/claude-code/types.js';

/**
 * 单文档导入结果。Result 模式：不抛异常，调用方按 ok/code 分支。
 */
export type ImportResult =
  | { ok: true; imported: boolean; sessionId: string; skipped?: boolean }
  | {
      ok: false;
      code: 'VALIDATION_ERROR' | 'HASH_MISMATCH' | 'IO_ERROR' | 'PARSE_ERROR';
      message: string;
      details?: unknown;
    };

/**
 * 批量导入结果。每个文件独立导入，失败不影响后续。
 */
export interface ImportBatchResult {
  results: ImportResult[];
  summary: { success: number; skipped: number; failed: number };
}

/**
 * Session 摘要，扩展 SessionState 加上 event_count。
 */
export interface SessionSummary extends SessionState {
  event_count: number;
}

/**
 * getEventSubtree 返回类型：根事件 + 所有后代。
 */
export interface EventSubtreeResult {
  root: NormalizedEvent;
  descendants: NormalizedEvent[];
}

/**
 * Session token 聚合，sum 所有 llm_call 事件的 tokens。
 */
export interface TokenSummary {
  total_input: number;
  total_output: number;
  total_cache_read: number;
  total_cache_write: number;
  total_cost_usd: number;
}

/**
 * 唯一抛出的异常：单例未 open 就调用 getDb()。
 * 调用方启动时应先 openDatabase()。
 */
export class DatabaseNotOpenError extends Error {
  constructor(message = 'Database is not open. Call openDatabase() first.') {
    super(message);
    this.name = 'DatabaseNotOpenError';
  }
}
