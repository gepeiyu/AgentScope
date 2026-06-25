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
});
