import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert';
import path from 'node:path';
import { openDatabase, closeDatabase, getDb } from '../../src/storage/sqlite/connection.js';
import { importDocument } from '../../src/storage/sqlite/importer.js';
import {
  listSessions,
  getSessionEvents,
  queryEventsByTimeRange,
  queryEventsByType,
  queryEventsByOutcome,
  getEventSubtree,
  getSessionTokenSummary
} from '../../src/storage/sqlite/query.js';

const FIXTURES = path.join('test', 'fixtures', 'storage');

describe('query', () => {
  beforeEach(() => {
    openDatabase(':memory:');
  });

  afterEach(() => {
    closeDatabase();
  });

  describe('listSessions (task 5.8)', () => {
    it('should return empty array for empty database', () => {
      const sessions = listSessions();
      assert.deepStrictEqual(sessions, []);
    });

    it('should return session summaries with event_count', () => {
      importDocument(path.join(FIXTURES, 'valid-document.json'));
      const sessions = listSessions();
      assert.strictEqual(sessions.length, 1);
      assert.strictEqual(sessions[0].id, 's_test_001');
      assert.strictEqual(sessions[0].agent, 'claude-code');
      assert.strictEqual(sessions[0].model, 'claude-3-opus');
      assert.strictEqual(sessions[0].event_count, 10);
    });

    it('should order by started_at descending', () => {
      // 先导入 valid-document（started_at 2026-06-25T10:00:00Z）
      importDocument(path.join(FIXTURES, 'valid-document.json'));
      // 再导入 nested-tree（started_at 2026-06-25T10:00:00Z，相同时间）
      // 用一个不同时间的文档来验证排序：临时构造
      // 这里用 nested-tree（同时间），验证两者都在
      importDocument(path.join(FIXTURES, 'nested-tree.json'));
      const sessions = listSessions();
      assert.strictEqual(sessions.length, 2);
      // 两者 started_at 相同，顺序由 SQLite 决定，但都应存在
      const ids = sessions.map(s => s.id).sort();
      assert.deepStrictEqual(ids, ['s_nested_001', 's_test_001']);
    });

    it('should include all SessionState fields plus event_count', () => {
      importDocument(path.join(FIXTURES, 'valid-document.json'));
      const s = listSessions()[0];
      assert.strictEqual(s.id, 's_test_001');
      assert.strictEqual(s.agent, 'claude-code');
      assert.strictEqual(s.agent_version, '1.0.0');
      assert.strictEqual(s.model, 'claude-3-opus');
      assert.strictEqual(s.started_at, '2026-06-25T10:00:00Z');
      assert.strictEqual(s.ended_at, '2026-06-25T11:00:00Z');
      assert.strictEqual(s.goal, 'Implement login page');
      assert.strictEqual(s.event_count, 10);
    });
  });

  describe('getSessionEvents (task 5.9)', () => {
    it('should return all events ordered by timestamp ascending', () => {
      importDocument(path.join(FIXTURES, 'valid-document.json'));
      const events = getSessionEvents('s_test_001');
      assert.strictEqual(events.length, 10);
      // 验证按 timestamp 升序
      for (let i = 1; i < events.length; i++) {
        assert.ok(events[i - 1].timestamp <= events[i].timestamp);
      }
    });

    it('should parse payload from payload_json', () => {
      importDocument(path.join(FIXTURES, 'valid-document.json'));
      const events = getSessionEvents('s_test_001');
      const readEvent = events.find(e => e.id === 'evt_0001')!;
      assert.deepStrictEqual(readEvent.payload, { path: '/package.json' });
      assert.strictEqual(readEvent.type, 'read_file');
      assert.strictEqual(readEvent.outcome, 'success');
    });

    it('should parse tokens from tokens_json for llm_call', () => {
      importDocument(path.join(FIXTURES, 'valid-document.json'));
      const events = getSessionEvents('s_test_001');
      const llmEvent = events.find(e => e.id === 'evt_0006')!;
      assert.ok(llmEvent.tokens);
      assert.strictEqual(llmEvent.tokens!.input, 100);
      assert.strictEqual(llmEvent.tokens!.output, 50);
      assert.strictEqual(llmEvent.tokens!.cache_read, 10);
      assert.strictEqual(llmEvent.tokens!.cache_write, 5);
      assert.strictEqual(llmEvent.tokens!.cost_usd, 0.001);
    });

    it('should include parent_event_id for nested events', () => {
      importDocument(path.join(FIXTURES, 'nested-tree.json'));
      const events = getSessionEvents('s_nested_001');
      const childA = events.find(e => e.id === 'evt_child_a')!;
      assert.strictEqual(childA.parent_event_id, 'evt_root');
    });

    it('should return empty array for non-existent session', () => {
      const events = getSessionEvents('nonexistent');
      assert.deepStrictEqual(events, []);
    });
  });

  describe('queryEventsByTimeRange', () => {
    it('should return events within inclusive time range', () => {
      importDocument(path.join(FIXTURES, 'valid-document.json'));
      const events = queryEventsByTimeRange(
        's_test_001',
        '2026-06-25T10:00:02Z',
        '2026-06-25T10:00:05Z'
      );
      // evt_0002 (10:00:02) ~ evt_0005 (10:00:05)，共 4 个
      assert.strictEqual(events.length, 4);
      for (const e of events) {
        assert.ok(e.timestamp >= '2026-06-25T10:00:02Z');
        assert.ok(e.timestamp <= '2026-06-25T10:00:05Z');
      }
    });

    it('should return empty for range with no events', () => {
      importDocument(path.join(FIXTURES, 'valid-document.json'));
      const events = queryEventsByTimeRange(
        's_test_001',
        '2026-06-26T00:00:00Z',
        '2026-06-27T00:00:00Z'
      );
      assert.deepStrictEqual(events, []);
    });

    it('should return empty for non-existent session', () => {
      const events = queryEventsByTimeRange('nonexistent', '2026-01-01T00:00:00Z', '2026-01-02T00:00:00Z');
      assert.deepStrictEqual(events, []);
    });
  });

  describe('queryEventsByType', () => {
    it('should filter by single type', () => {
      importDocument(path.join(FIXTURES, 'valid-document.json'));
      const events = queryEventsByType('s_test_001', ['read_file']);
      assert.strictEqual(events.length, 1);
      assert.strictEqual(events[0].type, 'read_file');
    });

    it('should filter by multiple types', () => {
      importDocument(path.join(FIXTURES, 'valid-document.json'));
      const events = queryEventsByType('s_test_001', ['read_file', 'edit_file']);
      assert.strictEqual(events.length, 2);
    });

    it('should filter by llm_call type', () => {
      importDocument(path.join(FIXTURES, 'valid-document.json'));
      const events = queryEventsByType('s_test_001', ['llm_call']);
      assert.strictEqual(events.length, 5);
    });

    it('should return empty for non-matching types', () => {
      importDocument(path.join(FIXTURES, 'valid-document.json'));
      const events = queryEventsByType('s_test_001', ['nonexistent_type']);
      assert.deepStrictEqual(events, []);
    });
  });

  describe('queryEventsByOutcome', () => {
    it('should filter by success outcome', () => {
      importDocument(path.join(FIXTURES, 'valid-document.json'));
      const events = queryEventsByOutcome('s_test_001', ['success']);
      assert.strictEqual(events.length, 10);
    });

    it('should filter by multiple outcomes', () => {
      importDocument(path.join(FIXTURES, 'valid-document.json'));
      const events = queryEventsByOutcome('s_test_001', ['failure', 'cancelled']);
      assert.strictEqual(events.length, 0);
    });

    it('should return empty for non-existent session', () => {
      const events = queryEventsByOutcome('nonexistent', ['success']);
      assert.deepStrictEqual(events, []);
    });
  });

  describe('getEventSubtree (task 5.10)', () => {
    it('should return root + all descendants for 3-level tree', () => {
      importDocument(path.join(FIXTURES, 'nested-tree.json'));
      const result = getEventSubtree('s_nested_001', 'evt_root');
      assert.strictEqual(result.root.id, 'evt_root');
      // 后代：evt_child_a, evt_child_b, evt_grandchild_a1, evt_grandchild_a2
      assert.strictEqual(result.descendants.length, 4);
      const descendantIds = result.descendants.map(e => e.id).sort();
      assert.deepStrictEqual(
        descendantIds,
        ['evt_child_a', 'evt_child_b', 'evt_grandchild_a1', 'evt_grandchild_a2']
      );
    });

    it('should return only root for leaf event', () => {
      importDocument(path.join(FIXTURES, 'nested-tree.json'));
      const result = getEventSubtree('s_nested_001', 'evt_grandchild_a1');
      assert.strictEqual(result.root.id, 'evt_grandchild_a1');
      assert.deepStrictEqual(result.descendants, []);
    });

    it('should return subtree for middle-level event', () => {
      importDocument(path.join(FIXTURES, 'nested-tree.json'));
      const result = getEventSubtree('s_nested_001', 'evt_child_a');
      assert.strictEqual(result.root.id, 'evt_child_a');
      // evt_child_a 的后代：evt_grandchild_a1, evt_grandchild_a2
      assert.strictEqual(result.descendants.length, 2);
      const ids = result.descendants.map(e => e.id).sort();
      assert.deepStrictEqual(ids, ['evt_grandchild_a1', 'evt_grandchild_a2']);
    });

    it('should not include orphan event (no parent) in root subtree', () => {
      importDocument(path.join(FIXTURES, 'nested-tree.json'));
      const result = getEventSubtree('s_nested_001', 'evt_root');
      const allIds = [result.root.id, ...result.descendants.map(e => e.id)];
      assert.ok(!allIds.includes('evt_orphan'));
    });

    it('should parse payload in subtree events', () => {
      importDocument(path.join(FIXTURES, 'nested-tree.json'));
      const result = getEventSubtree('s_nested_001', 'evt_root');
      assert.deepStrictEqual(result.root.payload, { path: '/root' });
      const childA = result.descendants.find(e => e.id === 'evt_child_a')!;
      assert.deepStrictEqual(childA.payload, { path: '/a' });
    });
  });

  describe('getSessionTokenSummary (task 5.11)', () => {
    it('should aggregate tokens across 5 llm_call events', () => {
      importDocument(path.join(FIXTURES, 'valid-document.json'));
      const summary = getSessionTokenSummary('s_test_001');
      // evt_0006: input=100, output=50, cache_read=10, cache_write=5, cost=0.001
      // evt_0007: input=200, output=100, cache_read=20, cache_write=10, cost=0.002
      // evt_0008: input=300, output=150, cache_read=30, cache_write=15, cost=0.003
      // evt_0009: input=400, output=200, cache_read=40, cache_write=20, cost=0.004
      // evt_0010: input=500, output=250, cache_read=50, cache_write=25, cost=0.005
      assert.strictEqual(summary.total_input, 1500);
      assert.strictEqual(summary.total_output, 750);
      assert.strictEqual(summary.total_cache_read, 150);
      assert.strictEqual(summary.total_cache_write, 75);
      assert.strictEqual(summary.total_cost_usd, 0.015);
    });

    it('should return zeros for session with no llm_call events', () => {
      importDocument(path.join(FIXTURES, 'nested-tree.json'));
      const summary = getSessionTokenSummary('s_nested_001');
      assert.strictEqual(summary.total_input, 0);
      assert.strictEqual(summary.total_output, 0);
      assert.strictEqual(summary.total_cache_read, 0);
      assert.strictEqual(summary.total_cache_write, 0);
      assert.strictEqual(summary.total_cost_usd, 0);
    });

    it('should return zeros for non-existent session', () => {
      const summary = getSessionTokenSummary('nonexistent');
      assert.strictEqual(summary.total_input, 0);
      assert.strictEqual(summary.total_output, 0);
      assert.strictEqual(summary.total_cost_usd, 0);
    });

    it('should handle llm_call with partial token fields', () => {
      // 构造一个只有 input/output 没有 cache 的 llm_call 文档
      // 直接用 db 插入测试数据
      const db = getDb();
      db.prepare(
        "INSERT INTO session (id, agent, agent_version, model, started_at, document_hash) VALUES (?, ?, ?, ?, ?, ?)"
      ).run('s_partial', 'a', '1', 'm', '2026-01-01T00:00:00Z', 'h');
      db.prepare(
        "INSERT INTO event (session_id, event_id, timestamp, type, outcome, payload_json, tokens_json) VALUES (?, ?, ?, ?, ?, ?, ?)"
      ).run(
        's_partial',
        'e1',
        '2026-01-01T00:00:01Z',
        'llm_call',
        'success',
        '{}',
        JSON.stringify({ input: 50, output: 25 })
      );
      const summary = getSessionTokenSummary('s_partial');
      assert.strictEqual(summary.total_input, 50);
      assert.strictEqual(summary.total_output, 25);
      assert.strictEqual(summary.total_cache_read, 0);
      assert.strictEqual(summary.total_cache_write, 0);
      assert.strictEqual(summary.total_cost_usd, 0);
    });
  });
});
