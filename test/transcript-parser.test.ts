import { describe, it } from 'node:test';
import assert from 'node:assert';
import path from 'node:path';
import { parseTranscript, extractGoal, truncateGoal } from '../src/adapters/claude-code/transcript-parser.js';

const FIXTURES_DIR = path.join('test', 'fixtures');

describe('transcript-parser', () => {
  describe('truncateGoal', () => {
    it('should truncate long goal to 500 chars', () => {
      const longGoal = 'x'.repeat(1000);
      const truncated = truncateGoal(longGoal);
      assert.strictEqual(truncated!.length, 500);
    });

    it('should not truncate short goal', () => {
      const shortGoal = 'Implement login page';
      const truncated = truncateGoal(shortGoal);
      assert.strictEqual(truncated, shortGoal);
    });

    it('should handle undefined', () => {
      const truncated = truncateGoal(undefined);
      assert.strictEqual(truncated, undefined);
    });
  });

  describe('extractGoal', () => {
    it('should extract goal from first user message', () => {
      const transcript = {
        messages: [
          { role: 'user', content: 'Implement login page', timestamp: '2024-01-01T00:00:00.000Z' },
          { role: 'assistant', content: 'Okay', timestamp: '2024-01-01T00:00:01.000Z' }
        ]
      };
      const goal = extractGoal(transcript as any);
      assert.strictEqual(goal, 'Implement login page');
    });

    it('should return undefined if no user messages', () => {
      const transcript = {
        messages: [
          { role: 'assistant', content: 'Okay', timestamp: '2024-01-01T00:00:00.000Z' }
        ]
      };
      const goal = extractGoal(transcript as any);
      assert.strictEqual(goal, undefined);
    });

    it('should return undefined if empty messages', () => {
      const transcript = { messages: [] };
      const goal = extractGoal(transcript);
      assert.strictEqual(goal, undefined);
    });
  });

  describe('parseTranscript', () => {
    it('should parse full transcript with goal and LLM calls', () => {
      const result = parseTranscript(path.join(FIXTURES_DIR, 'transcript-full.json'));
      assert.ok(result.goal);
      assert.strictEqual(result.goal!.length, 500);
      assert.strictEqual(result.llm_calls.length, 2);

      // 第一个 LLM call（完整 token 数据）
      assert.strictEqual(result.llm_calls[0].input_tokens, 150);
      assert.strictEqual(result.llm_calls[0].output_tokens, 200);
      assert.strictEqual(result.llm_calls[0].cache_read_tokens, 30);
      assert.strictEqual(result.llm_calls[0].cache_write_tokens, 50);
      assert.strictEqual(result.llm_calls[0].cost_usd, 0.00123);

      // 第二个 LLM call（部分 token 数据）
      assert.strictEqual(result.llm_calls[1].input_tokens, 100);
      assert.strictEqual(result.llm_calls[1].output_tokens, 50);
      assert.strictEqual(result.llm_calls[1].cache_read_tokens, undefined);
      assert.strictEqual(result.llm_calls[1].cache_write_tokens, undefined);
      assert.strictEqual(result.llm_calls[1].cost_usd, undefined);
    });

    it('should parse partial transcript without goal', () => {
      const result = parseTranscript(path.join(FIXTURES_DIR, 'transcript-partial.json'));
      assert.strictEqual(result.goal, undefined);
      assert.strictEqual(result.llm_calls.length, 1);
    });

    it('should parse empty transcript', () => {
      const result = parseTranscript(path.join(FIXTURES_DIR, 'transcript-empty.json'));
      assert.strictEqual(result.goal, undefined);
      assert.strictEqual(result.llm_calls.length, 0);
    });

    it('should return empty result for non-existent file', () => {
      const result = parseTranscript(path.join(FIXTURES_DIR, 'non-existent.json'));
      assert.strictEqual(result.goal, undefined);
      assert.strictEqual(result.llm_calls.length, 0);
    });
  });
});
