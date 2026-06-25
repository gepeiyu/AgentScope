import { describe, it } from 'node:test';
import assert from 'node:assert';
import type { RawEvent, NormalizedEvent, SessionState } from '../src/adapters/claude-code/types.js';

describe('types', () => {
  it('should define RawEvent type', () => {
    const rawEvent: RawEvent = {
      phase: 'pre',
      tool_name: 'Read',
      tool_input: { file_path: '/test.ts' },
      timestamp: '2024-01-01T00:00:00.000Z',
      session_id: 'test-session'
    };
    assert.ok(rawEvent);
  });

  it('should define NormalizedEvent type', () => {
    const event: NormalizedEvent = {
      id: 'evt_0001',
      timestamp: '2024-01-01T00:00:00.000Z',
      type: 'read_file',
      outcome: 'success',
      payload: { path: '/test.ts' }
    };
    assert.ok(event);
  });

  it('should define SessionState type', () => {
    const state: SessionState = {
      id: 'test-session',
      agent: 'claude-code',
      agent_version: '1.0.0',
      model: 'claude-3-opus',
      started_at: '2024-01-01T00:00:00.000Z'
    };
    assert.ok(state);
  });
});
