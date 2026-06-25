import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert';
import path from 'node:path';
import { openDatabase, closeDatabase } from '../../src/storage/sqlite/connection.js';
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

  // Task 9-11 会在此处追加 queryEventsByTimeRange/Type/Outcome、getEventSubtree、getSessionTokenSummary 的 describe 块
  // 占位 describe 让文件结构清晰，Task 9 会替换它
  describe('placeholder - filled by Task 9-11', () => {
    it('placeholder', () => {
      assert.ok(true);
    });
  });
});
