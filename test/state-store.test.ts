import { describe, it, before, after } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { appendEvent, readAllEvents, writeSessionMeta, readSessionMeta } from '../src/adapters/claude-code/state-store.js';
import type { RawEvent, SessionState } from '../src/adapters/claude-code/types.js';

describe('state-store', () => {
  let tempDir: string;
  let originalCwd: string;

  before(() => {
    originalCwd = process.cwd();
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'state-store-test-'));
    process.chdir(tempDir);
  });

  after(() => {
    process.chdir(originalCwd);
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('should write and read session meta', () => {
    const session: SessionState = {
      id: 'test-session-1',
      agent: 'claude-code',
      agent_version: '1.0.0',
      model: 'claude-3-opus',
      started_at: '2024-01-01T00:00:00.000Z'
    };

    writeSessionMeta(session);
    const readBack = readSessionMeta('test-session-1');
    assert.deepStrictEqual(readBack, session);
  });

  it('should append and read raw events', () => {
    const sessionId = 'test-session-2';
    const event1: RawEvent = {
      phase: 'pre',
      tool_name: 'Read',
      tool_input: { file_path: '/test.ts' },
      timestamp: '2024-01-01T00:00:01.000Z',
      session_id: sessionId
    };
    const event2: RawEvent = {
      phase: 'post',
      tool_name: 'Read',
      exit_code: 0,
      timestamp: '2024-01-01T00:00:02.000Z',
      session_id: sessionId
    };

    appendEvent(sessionId, event1);
    appendEvent(sessionId, event2);

    const events = readAllEvents(sessionId);
    assert.strictEqual(events.length, 2);
    assert.deepStrictEqual(events[0], event1);
    assert.deepStrictEqual(events[1], event2);
  });

  it('should return empty array for non-existent session', () => {
    const events = readAllEvents('non-existent-session');
    assert.deepStrictEqual(events, []);
  });

  it('should return undefined for non-existent session meta', () => {
    const meta = readSessionMeta('non-existent-session');
    assert.strictEqual(meta, undefined);
  });
});
