import { describe, it, before, after } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { emitDocument, assembleDocument } from '../src/adapters/claude-code/emitter.js';
import type { SessionState, NormalizedEvent } from '../src/adapters/claude-code/types.js';

describe('emitter', () => {
  let tempDir: string;
  let originalCwd: string;

  before(() => {
    originalCwd = process.cwd();
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'emitter-test-'));
    process.chdir(tempDir);
  });

  after(() => {
    process.chdir(originalCwd);
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  const sampleSession: SessionState = {
    id: 'test-session',
    agent: 'claude-code',
    agent_version: '1.0.0',
    model: 'claude-3-opus',
    started_at: '2024-01-01T00:00:00.000Z',
    ended_at: '2024-01-01T00:10:00.000Z',
    goal: 'Implement login page'
  };

  const sampleEvents: NormalizedEvent[] = [
    {
      id: 'evt_0001',
      timestamp: '2024-01-01T00:00:01.000Z',
      type: 'read_file',
      outcome: 'success',
      payload: { path: '/package.json' }
    }
  ];

  describe('assembleDocument', () => {
    it('should assemble valid document', () => {
      const doc = assembleDocument(sampleSession, sampleEvents);
      assert.strictEqual(doc.schema_version, '0.1.0');
      assert.deepStrictEqual(doc.session, sampleSession);
      assert.deepStrictEqual(doc.events, sampleEvents);
    });
  });

  describe('emitDocument', () => {
    it('should emit valid document to file', () => {
      const result = emitDocument(sampleSession, sampleEvents);
      assert.strictEqual(result.success, true);

      const outputPath = path.join('replay-sessions', 'test-session.agent-replay.json');
      assert.ok(fs.existsSync(outputPath));

      const content = fs.readFileSync(outputPath, 'utf8');
      const writtenDoc = JSON.parse(content);
      assert.strictEqual(writtenDoc.schema_version, '0.1.0');
    });

    it('should reject document without events', () => {
      const result = emitDocument(sampleSession, []);
      assert.strictEqual(result.success, false);
      assert.ok(result.errors.length > 0);
    });
  });
});
