import { describe, it } from 'node:test';
import assert from 'node:assert';
import { normalizeEvents, pairPrePostEvents, computeDiff, assignEventIds, deriveOutcome } from '../src/adapters/claude-code/normalizer.js';
import type { RawEvent, NormalizedEvent } from '../src/adapters/claude-code/types.js';

describe('normalizer', () => {
  describe('computeDiff', () => {
    it('should compute unified diff from old and new strings', () => {
      const oldStr = 'line1\nline2\nline3';
      const newStr = 'line1\nmodified\nline3';
      const diff = computeDiff(oldStr, newStr);
      assert.ok(diff.includes('-line2'));
      assert.ok(diff.includes('+modified'));
    });

    it('should handle empty strings', () => {
      const diff = computeDiff('', 'content');
      assert.ok(diff.includes('+content'));
    });
  });

  describe('deriveOutcome', () => {
    it('should derive success from exit code 0', () => {
      assert.strictEqual(deriveOutcome(0), 'success');
    });

    it('should derive failure from non-zero exit code', () => {
      assert.strictEqual(deriveOutcome(1), 'failure');
      assert.strictEqual(deriveOutcome(-1), 'failure');
    });

    it('should default to success for undefined exit code', () => {
      assert.strictEqual(deriveOutcome(undefined), 'success');
    });
  });

  describe('pairPrePostEvents', () => {
    it('should pair pre and post events', () => {
      const events: RawEvent[] = [
        { phase: 'pre', tool_name: 'Read', tool_input: { file_path: '/a.ts' }, timestamp: '2024-01-01T00:00:01.000Z' },
        { phase: 'post', tool_name: 'Read', exit_code: 0, timestamp: '2024-01-01T00:00:02.000Z' },
        { phase: 'pre', tool_name: 'Edit', tool_input: { file_path: '/b.ts' }, timestamp: '2024-01-01T00:00:03.000Z' }
      ];

      const pairs = pairPrePostEvents(events);
      assert.strictEqual(pairs.length, 2);
      assert.ok(pairs[0].pre);
      assert.ok(pairs[0].post);
      assert.ok(pairs[1].pre);
      assert.strictEqual(pairs[1].post, undefined); // cancelled
    });
  });

  describe('assignEventIds', () => {
    it('should assign sequential evt_NNNN ids', () => {
      const events: NormalizedEvent[] = [
        { id: '', timestamp: '2024-01-01T00:00:01.000Z', type: 'read_file', outcome: 'success' },
        { id: '', timestamp: '2024-01-01T00:00:02.000Z', type: 'edit_file', outcome: 'success' }
      ];

      const assigned = assignEventIds(events);
      assert.strictEqual(assigned[0].id, 'evt_0001');
      assert.strictEqual(assigned[1].id, 'evt_0002');
    });
  });

  describe('normalizeEvents', () => {
    it('should normalize read_file event', () => {
      const preEvent: RawEvent = {
        phase: 'pre',
        tool_name: 'Read',
        tool_input: { file_path: '/test.ts' },
        timestamp: '2024-01-01T00:00:00.000Z'
      };
      const postEvent: RawEvent = {
        phase: 'post',
        tool_name: 'Read',
        exit_code: 0,
        timestamp: '2024-01-01T00:00:01.000Z'
      };

      const normalized = normalizeEvents([preEvent, postEvent], []);
      assert.strictEqual(normalized.length, 1);
      assert.strictEqual(normalized[0].type, 'read_file');
      assert.deepStrictEqual(normalized[0].payload, { path: '/test.ts' });
    });

    it('should normalize edit_file event with diff', () => {
      const preEvent: RawEvent = {
        phase: 'pre',
        tool_name: 'Edit',
        tool_input: {
          file_path: '/test.ts',
          old_string: 'const x = 1;',
          new_string: 'const x = 2;'
        },
        timestamp: '2024-01-01T00:00:00.000Z'
      };
      const postEvent: RawEvent = {
        phase: 'post',
        tool_name: 'Edit',
        exit_code: 0,
        timestamp: '2024-01-01T00:00:01.000Z'
      };

      const normalized = normalizeEvents([preEvent, postEvent], []);
      assert.strictEqual(normalized[0].type, 'edit_file');
      assert.ok((normalized[0].payload as any).path);
      assert.ok((normalized[0].payload as any).diff);
    });

    it('should normalize run_test event', () => {
      const preEvent: RawEvent = {
        phase: 'pre',
        tool_name: 'Bash',
        tool_input: { command: 'npm test' },
        timestamp: '2024-01-01T00:00:00.000Z'
      };
      const postEvent: RawEvent = {
        phase: 'post',
        tool_name: 'Bash',
        exit_code: 0,
        timestamp: '2024-01-01T00:00:01.000Z'
      };

      const normalized = normalizeEvents([preEvent, postEvent], []);
      assert.strictEqual(normalized[0].type, 'run_test');
      assert.deepStrictEqual(normalized[0].payload, { command: 'npm test', exit_code: 0 });
    });

    it('should normalize call_api event for non-test Bash', () => {
      const preEvent: RawEvent = {
        phase: 'pre',
        tool_name: 'Bash',
        tool_input: { command: 'npm install' },
        timestamp: '2024-01-01T00:00:00.000Z'
      };
      const postEvent: RawEvent = {
        phase: 'post',
        tool_name: 'Bash',
        exit_code: 0,
        timestamp: '2024-01-01T00:00:01.000Z'
      };

      const normalized = normalizeEvents([preEvent, postEvent], []);
      assert.strictEqual(normalized[0].type, 'call_api');
      assert.deepStrictEqual(normalized[0].payload, { endpoint: 'bash', method: 'POST', status_code: 0 });
    });

    it('should mark unpaired pre events as cancelled', () => {
      const preEvent: RawEvent = {
        phase: 'pre',
        tool_name: 'Read',
        tool_input: { file_path: '/test.ts' },
        timestamp: '2024-01-01T00:00:00.000Z'
      };

      const normalized = normalizeEvents([preEvent], []);
      assert.strictEqual(normalized.length, 1);
      assert.strictEqual(normalized[0].outcome, 'cancelled');
    });
  });
});
