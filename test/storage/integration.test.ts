// test/storage/integration.test.ts
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {
  openDatabase,
  closeDatabase,
  importDocument,
  importBatch,
  listSessions,
  getSessionEvents,
  queryEventsByTimeRange,
  queryEventsByType,
  getEventSubtree,
  getSessionTokenSummary
} from '../../src/storage/sqlite/index.js';

describe('storage integration (task 5.12)', () => {
  let tempDbPath: string;

  before(() => {
    // 用临时文件库做集成测试，验证真实文件 I/O
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'replay-storage-integration-'));
    tempDbPath = path.join(tempDir, 'replay.db');
    openDatabase(tempDbPath);
  });

  after(() => {
    closeDatabase();
    const tempDir = path.dirname(tempDbPath);
    if (fs.existsSync(tempDir)) {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('should import real document and query end-to-end', () => {
    // 1. 导入合法文档
    const result = importDocument(path.join('test', 'fixtures', 'storage', 'valid-document.json'));
    assert.strictEqual(result.ok, true);
    if (!result.ok) return;
    assert.strictEqual(result.imported, true);
    assert.strictEqual(result.sessionId, 's_test_001');

    // 2. listSessions 应包含该 session
    const sessions = listSessions();
    assert.strictEqual(sessions.length, 1);
    assert.strictEqual(sessions[0].id, 's_test_001');
    assert.strictEqual(sessions[0].event_count, 10);

    // 3. getSessionEvents 应返回 10 个事件，payload/tokens 已解析
    const events = getSessionEvents('s_test_001');
    assert.strictEqual(events.length, 10);
    const readEvent = events.find(e => e.id === 'evt_0001')!;
    assert.deepStrictEqual(readEvent.payload, { path: '/package.json' });
    const llmEvent = events.find(e => e.id === 'evt_0006')!;
    assert.ok(llmEvent.tokens);
    assert.strictEqual(llmEvent.tokens!.input, 100);

    // 4. queryEventsByTimeRange
    const timeRangeEvents = queryEventsByTimeRange(
      's_test_001',
      '2026-06-25T10:00:01Z',
      '2026-06-25T10:00:03Z'
    );
    assert.strictEqual(timeRangeEvents.length, 3);

    // 5. queryEventsByType
    const llmCalls = queryEventsByType('s_test_001', ['llm_call']);
    assert.strictEqual(llmCalls.length, 5);

    // 6. getSessionTokenSummary
    const tokenSummary = getSessionTokenSummary('s_test_001');
    assert.strictEqual(tokenSummary.total_input, 1500);
    assert.strictEqual(tokenSummary.total_output, 750);
    assert.strictEqual(tokenSummary.total_cost_usd, 0.015);
  });

  it('should import nested tree and query subtree', () => {
    const result = importDocument(path.join('test', 'fixtures', 'storage', 'nested-tree.json'));
    assert.strictEqual(result.ok, true);

    const subtree = getEventSubtree('s_nested_001', 'evt_root');
    assert.strictEqual(subtree.root.id, 'evt_root');
    assert.strictEqual(subtree.descendants.length, 4);
  });

  it('should support batch import with mixed results', () => {
    // 先用一个新的 :memory: 库验证批量（避免与上一个测试的 session 冲突）
    closeDatabase();
    openDatabase(':memory:');

    const batchResult = importBatch([
      path.join('test', 'fixtures', 'storage', 'valid-document.json'),
      path.join('test', 'fixtures', 'storage', 'invalid-document.json'),
      path.join('test', 'fixtures', 'storage', 'nested-tree.json')
    ]);
    assert.strictEqual(batchResult.summary.success, 2);
    assert.strictEqual(batchResult.summary.failed, 1);
    assert.strictEqual(batchResult.summary.skipped, 0);

    // 验证数据库中有 2 个 session
    const sessions = listSessions();
    assert.strictEqual(sessions.length, 2);
  });

  it('should persist data across connection reopen (file-based)', () => {
    // 关闭当前 :memory:，重开文件库验证持久化
    closeDatabase();
    openDatabase(tempDbPath);

    // 第一个测试导入的 s_test_001 应仍在
    const sessions = listSessions();
    const ids = sessions.map(s => s.id);
    assert.ok(ids.includes('s_test_001'));
  });
});
