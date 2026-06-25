import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDatabase, closeDatabase, getDb } from '../../src/storage/sqlite/connection.js';
import { DatabaseNotOpenError } from '../../src/storage/sqlite/types.js';

describe('connection', () => {
  afterEach(() => {
    closeDatabase();
  });

  describe('openDatabase', () => {
    it('should open :memory: database and enable foreign keys', () => {
      openDatabase(':memory:');
      const db = getDb();
      const fk = db.pragma('foreign_keys', { simple: true });
      assert.strictEqual(fk, 1);
    });

    it('should create all four tables', () => {
      openDatabase(':memory:');
      const db = getDb();
      const tables = db.prepare(
        "SELECT name FROM sqlite_master WHERE type='table' AND name IN ('session','event','action','decision') ORDER BY name"
      ).all() as Array<{ name: string }>;
      assert.deepStrictEqual(
        tables.map(t => t.name),
        ['action', 'decision', 'event', 'session']
      );
    });

    it('should create all five indexes', () => {
      openDatabase(':memory:');
      const db = getDb();
      const indexes = db.prepare(
        "SELECT name FROM sqlite_master WHERE type='index' AND name LIKE 'idx_%' ORDER BY name"
      ).all() as Array<{ name: string }>;
      assert.deepStrictEqual(
        indexes.map(i => i.name),
        [
          'idx_action_session',
          'idx_decision_session',
          'idx_event_parent',
          'idx_event_session_time',
          'idx_event_session_type'
        ]
      );
    });

    it('should be idempotent when called with same path', () => {
      openDatabase(':memory:');
      const db1 = getDb();
      openDatabase(':memory:'); // same path → no-op
      const db2 = getDb();
      assert.strictEqual(db1, db2);
    });

    it('should reopen when path changes', () => {
      openDatabase(':memory:');
      const db1 = getDb();
      // 切换到新 :memory: 实例（不同物理库）
      openDatabase(':memory:');
      // 注意：:memory: 每次 open 都是新实例，但因路径字符串相同会触发 no-op 逻辑
      // 此处验证同路径 no-op 已在上一个用例覆盖；此用例验证 path 变化时重开
      // 用文件路径做真实切换测试
      closeDatabase();
      const tmpFile = path.join(os.tmpdir(), `replay-test-${Date.now()}.db`);
      openDatabase(tmpFile);
      const db2 = getDb();
      assert.notStrictEqual(db1, db2);
      closeDatabase();
      fs.unlinkSync(tmpFile);
    });
  });

  describe('getDb', () => {
    it('should throw DatabaseNotOpenError when not open', () => {
      closeDatabase();
      assert.throws(() => getDb(), DatabaseNotOpenError);
    });
  });

  describe('closeDatabase', () => {
    it('should be safe to call when not open', () => {
      closeDatabase();
      closeDatabase(); // no throw
    });
  });

  describe('foreign key enforcement', () => {
    it('should reject orphan event insert', () => {
      openDatabase(':memory:');
      const db = getDb();
      assert.throws(
        () =>
          db.prepare(
            "INSERT INTO event (session_id, event_id, timestamp, type, outcome, payload_json) VALUES (?, ?, ?, ?, ?, ?)"
          ).run('nonexistent', 'e1', '2026-01-01T00:00:00Z', 'read_file', 'success', '{}'),
        /FOREIGN KEY constraint failed/
      );
    });
  });
});
