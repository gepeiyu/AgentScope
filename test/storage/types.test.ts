import { describe, it } from 'node:test';
import assert from 'node:assert';
import type {
  ImportResult,
  ImportBatchResult,
  SessionSummary,
  EventSubtreeResult,
  TokenSummary
} from '../../src/storage/sqlite/types.js';
import { DatabaseNotOpenError } from '../../src/storage/sqlite/types.js';

describe('storage types', () => {
  it('ImportResult success shape', () => {
    const r: ImportResult = { ok: true, imported: true, sessionId: 's1' };
    assert.strictEqual(r.ok, true);
  });

  it('ImportResult skipped shape', () => {
    const r: ImportResult = { ok: true, imported: false, sessionId: 's1', skipped: true };
    assert.strictEqual(r.imported, false);
    assert.strictEqual(r.skipped, true);
  });

  it('ImportResult error shape', () => {
    const r: ImportResult = {
      ok: false,
      code: 'VALIDATION_ERROR',
      message: 'bad doc',
      details: [{ path: '/events/0' }]
    };
    assert.strictEqual(r.code, 'VALIDATION_ERROR');
  });

  it('ImportBatchResult shape', () => {
    const b: ImportBatchResult = {
      results: [{ ok: true, imported: true, sessionId: 's1' }],
      summary: { success: 1, skipped: 0, failed: 0 }
    };
    assert.strictEqual(b.summary.success, 1);
  });

  it('SessionSummary extends SessionState with event_count', () => {
    const s: SessionSummary = {
      id: 's1',
      agent: 'claude-code',
      agent_version: '1.0.0',
      model: 'm',
      started_at: '2026-06-25T00:00:00Z',
      ended_at: '2026-06-25T01:00:00Z',
      goal: 'g',
      event_count: 5
    };
    assert.strictEqual(s.event_count, 5);
  });

  it('EventSubtreeResult shape', () => {
    const r: EventSubtreeResult = {
      root: { id: 'e1', timestamp: 't', type: 'read_file', outcome: 'success' },
      descendants: []
    };
    assert.strictEqual(r.root.id, 'e1');
  });

  it('TokenSummary shape', () => {
    const t: TokenSummary = {
      total_input: 100,
      total_output: 200,
      total_cache_read: 10,
      total_cache_write: 20,
      total_cost_usd: 0.005
    };
    assert.strictEqual(t.total_input, 100);
  });

  it('DatabaseNotOpenError is throwable', () => {
    assert.throws(() => { throw new DatabaseNotOpenError('not open'); }, DatabaseNotOpenError);
  });
});
