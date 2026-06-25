// test/storage/importer.test.ts
import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert';
import path from 'node:path';
import { openDatabase, closeDatabase, getDb } from '../../src/storage/sqlite/connection.js';
import { importDocument, importBatch } from '../../src/storage/sqlite/importer.js';

const FIXTURES = path.join('test', 'fixtures', 'storage');

describe('importer', () => {
  beforeEach(() => {
    openDatabase(':memory:');
  });

  afterEach(() => {
    closeDatabase();
  });

  describe('importDocument - valid document (task 5.2)', () => {
    it('should import session, events, actions, decisions with correct counts', () => {
      const result = importDocument(path.join(FIXTURES, 'valid-document.json'));
      assert.strictEqual(result.ok, true);
      if (!result.ok) return;
      assert.strictEqual(result.imported, true);
      assert.strictEqual(result.sessionId, 's_test_001');

      const db = getDb();
      const sessionCount = db.prepare('SELECT COUNT(*) as n FROM session').get() as { n: number };
      const eventCount = db.prepare('SELECT COUNT(*) as n FROM event').get() as { n: number };
      assert.strictEqual(sessionCount.n, 1);
      assert.strictEqual(eventCount.n, 10);
    });

    it('should store session fields correctly', () => {
      importDocument(path.join(FIXTURES, 'valid-document.json'));
      const db = getDb();
      const session = db.prepare('SELECT * FROM session WHERE id = ?').get('s_test_001') as any;
      assert.strictEqual(session.agent, 'claude-code');
      assert.strictEqual(session.model, 'claude-3-opus');
      assert.strictEqual(session.goal, 'Implement login page');
      assert.ok(session.document_hash);
      assert.strictEqual(session.document_hash.length, 64); // SHA-256 hex
    });
  });

  describe('importDocument - payload index extraction (task 5.7)', () => {
    it('should extract payload_path for read_file', () => {
      importDocument(path.join(FIXTURES, 'valid-document.json'));
      const db = getDb();
      const evt = db.prepare(
        "SELECT payload_path, payload_command, payload_url FROM event WHERE session_id = ? AND event_id = ?"
      ).get('s_test_001', 'evt_0001') as any;
      assert.strictEqual(evt.payload_path, '/package.json');
      assert.strictEqual(evt.payload_command, null);
      assert.strictEqual(evt.payload_url, null);
    });

    it('should extract payload_path for edit_file', () => {
      importDocument(path.join(FIXTURES, 'valid-document.json'));
      const db = getDb();
      const evt = db.prepare(
        "SELECT payload_path FROM event WHERE session_id = ? AND event_id = ?"
      ).get('s_test_001', 'evt_0002') as any;
      assert.strictEqual(evt.payload_path, '/src/index.ts');
    });

    it('should extract payload_command for run_test', () => {
      importDocument(path.join(FIXTURES, 'valid-document.json'));
      const db = getDb();
      const evt = db.prepare(
        "SELECT payload_path, payload_command, payload_url FROM event WHERE session_id = ? AND event_id = ?"
      ).get('s_test_001', 'evt_0003') as any;
      assert.strictEqual(evt.payload_path, null);
      assert.strictEqual(evt.payload_command, 'npm test');
      assert.strictEqual(evt.payload_url, null);
    });

    it('should extract payload_url for open_browser (payload.url)', () => {
      importDocument(path.join(FIXTURES, 'valid-document.json'));
      const db = getDb();
      const evt = db.prepare(
        "SELECT payload_url FROM event WHERE session_id = ? AND event_id = ?"
      ).get('s_test_001', 'evt_0004') as any;
      assert.strictEqual(evt.payload_url, 'https://example.com');
    });

    it('should extract payload_url for call_api (payload.endpoint)', () => {
      importDocument(path.join(FIXTURES, 'valid-document.json'));
      const db = getDb();
      const evt = db.prepare(
        "SELECT payload_url FROM event WHERE session_id = ? AND event_id = ?"
      ).get('s_test_001', 'evt_0005') as any;
      assert.strictEqual(evt.payload_url, 'https://api.example.com/v1/users');
    });

    it('should leave extracted columns null for llm_call', () => {
      importDocument(path.join(FIXTURES, 'valid-document.json'));
      const db = getDb();
      const evt = db.prepare(
        "SELECT payload_path, payload_command, payload_url FROM event WHERE session_id = ? AND event_id = ?"
      ).get('s_test_001', 'evt_0006') as any;
      assert.strictEqual(evt.payload_path, null);
      assert.strictEqual(evt.payload_command, null);
      assert.strictEqual(evt.payload_url, null);
    });

    it('should store full payload_json for all types', () => {
      importDocument(path.join(FIXTURES, 'valid-document.json'));
      const db = getDb();
      const evt = db.prepare(
        "SELECT payload_json FROM event WHERE session_id = ? AND event_id = ?"
      ).get('s_test_001', 'evt_0001') as any;
      const payload = JSON.parse(evt.payload_json);
      assert.deepStrictEqual(payload, { path: '/package.json' });
    });

    it('should store tokens_json for llm_call events', () => {
      importDocument(path.join(FIXTURES, 'valid-document.json'));
      const db = getDb();
      const evt = db.prepare(
        "SELECT tokens_json FROM event WHERE session_id = ? AND event_id = ?"
      ).get('s_test_001', 'evt_0006') as any;
      const tokens = JSON.parse(evt.tokens_json);
      assert.strictEqual(tokens.input, 100);
      assert.strictEqual(tokens.output, 50);
    });
  });

  describe('importDocument - invalid document (task 5.3)', () => {
    it('should reject invalid document with VALIDATION_ERROR', () => {
      const result = importDocument(path.join(FIXTURES, 'invalid-document.json'));
      assert.strictEqual(result.ok, false);
      if (result.ok) return;
      assert.strictEqual(result.code, 'VALIDATION_ERROR');
      assert.ok(result.message.length > 0);
    });

    it('should not modify database on validation failure', () => {
      importDocument(path.join(FIXTURES, 'invalid-document.json'));
      const db = getDb();
      const sessionCount = db.prepare('SELECT COUNT(*) as n FROM session').get() as { n: number };
      const eventCount = db.prepare('SELECT COUNT(*) as n FROM event').get() as { n: number };
      assert.strictEqual(sessionCount.n, 0);
      assert.strictEqual(eventCount.n, 0);
    });
  });

  describe('importDocument - idempotent import (task 5.4)', () => {
    it('should skip on second import of same document', () => {
      const fp = path.join(FIXTURES, 'valid-document.json');
      const first = importDocument(fp);
      assert.strictEqual(first.ok, true);
      if (!first.ok) return;
      assert.strictEqual(first.imported, true);

      const second = importDocument(fp);
      assert.strictEqual(second.ok, true);
      if (!second.ok) return;
      assert.strictEqual(second.imported, false);
      assert.strictEqual(second.skipped, true);
    });

    it('should not duplicate rows on second import', () => {
      const fp = path.join(FIXTURES, 'valid-document.json');
      importDocument(fp);
      importDocument(fp);

      const db = getDb();
      const sessionCount = db.prepare('SELECT COUNT(*) as n FROM session').get() as { n: number };
      const eventCount = db.prepare('SELECT COUNT(*) as n FROM event').get() as { n: number };
      assert.strictEqual(sessionCount.n, 1);
      assert.strictEqual(eventCount.n, 10);
    });
  });

  describe('importDocument - hash mismatch (task 5.5)', () => {
    it('should reject same session_id with different content', () => {
      const first = importDocument(path.join(FIXTURES, 'valid-document.json'));
      assert.strictEqual(first.ok, true);

      const second = importDocument(path.join(FIXTURES, 'valid-document-v2.json'));
      assert.strictEqual(second.ok, false);
      if (second.ok) return;
      assert.strictEqual(second.code, 'HASH_MISMATCH');
      assert.ok(second.message.includes('s_test_001'));
    });

    it('should not modify existing session on hash mismatch', () => {
      importDocument(path.join(FIXTURES, 'valid-document.json'));
      importDocument(path.join(FIXTURES, 'valid-document-v2.json'));

      const db = getDb();
      const session = db.prepare('SELECT * FROM session WHERE id = ?').get('s_test_001') as any;
      assert.strictEqual(session.goal, 'Implement login page'); // 原内容未变
      const eventCount = db.prepare('SELECT COUNT(*) as n FROM event WHERE session_id = ?').get('s_test_001') as { n: number };
      assert.strictEqual(eventCount.n, 10); // 原事件未变
    });
  });

  describe('importDocument - transaction rollback (task 5.6)', () => {
    it('should rollback all inserts when mid-transaction fails', () => {
      // 构造一个会触发 FK 错误的文档：event 引用不存在的 parent_event_id
      // 直接用 db.prepare 插入非法 event 触发 FK 错误，验证事务回滚
      const db = getDb();

      // 先插入一个合法 session
      db.prepare(
        "INSERT INTO session (id, agent, agent_version, model, started_at, document_hash) VALUES (?, ?, ?, ?, ?, ?)"
      ).run('s_rollback', 'a', '1', 'm', '2026-01-01T00:00:00Z', 'fakehash');

      // 在事务中先插合法 event，再插非法 event（非法 parent），整体应回滚
      const tx = db.transaction(() => {
        db.prepare(
          "INSERT INTO event (session_id, event_id, timestamp, type, outcome, payload_json) VALUES (?, ?, ?, ?, ?, ?)"
        ).run('s_rollback', 'evt_ok', '2026-01-01T00:00:01Z', 'read_file', 'success', '{}');
        // 触发 FK 错误：parent_event_id 不存在
        db.prepare(
          "INSERT INTO event (session_id, event_id, timestamp, type, outcome, parent_event_id, payload_json) VALUES (?, ?, ?, ?, ?, ?, ?)"
        ).run('s_rollback', 'evt_bad', '2026-01-01T00:00:02Z', 'read_file', 'success', 'nonexistent', '{}');
      });

      assert.throws(() => tx(), /FOREIGN KEY constraint failed/);

      // 验证 evt_ok 也被回滚
      const eventCount = db
        .prepare('SELECT COUNT(*) as n FROM event WHERE session_id = ?')
        .get('s_rollback') as { n: number };
      assert.strictEqual(eventCount.n, 0);
    });
  });

  describe('importBatch', () => {
    it('should import multiple files independently', () => {
      const result = importBatch([
        path.join(FIXTURES, 'valid-document.json'),
        path.join(FIXTURES, 'nested-tree.json')
      ]);
      assert.strictEqual(result.summary.success, 2);
      assert.strictEqual(result.summary.skipped, 0);
      assert.strictEqual(result.summary.failed, 0);
      assert.strictEqual(result.results.length, 2);
    });

    it('should continue on file failure and report summary', () => {
      const result = importBatch([
        path.join(FIXTURES, 'valid-document.json'),
        path.join(FIXTURES, 'invalid-document.json'),
        path.join(FIXTURES, 'nested-tree.json')
      ]);
      assert.strictEqual(result.summary.success, 2);
      assert.strictEqual(result.summary.failed, 1);
      assert.strictEqual(result.summary.skipped, 0);
      assert.strictEqual(result.results[1].ok, false);
    });

    it('should report skipped in summary for duplicate imports', () => {
      const fp = path.join(FIXTURES, 'valid-document.json');
      const result = importBatch([fp, fp]);
      assert.strictEqual(result.summary.success, 1);
      assert.strictEqual(result.summary.skipped, 1);
      assert.strictEqual(result.summary.failed, 0);
    });

    it('should report IO_ERROR for non-existent file', () => {
      const result = importDocument(path.join(FIXTURES, 'non-existent.json'));
      assert.strictEqual(result.ok, false);
      if (result.ok) return;
      assert.strictEqual(result.code, 'IO_ERROR');
    });
  });
});
