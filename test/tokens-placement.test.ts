import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateTokensPlacement } from '../src/validator/tokens-placement';
import { ErrorCode } from '../src/validator/types';

function makeDoc(events: Array<Record<string, unknown>>) {
  return {
    schema_version: '0.1.0',
    session: { id: 's1', agent: 'a', agent_version: '1', model: 'm', started_at: '2026-06-25T00:00:00Z' },
    events
  };
}

test('llm_call with tokens passes', () => {
  const doc = makeDoc([
    { id: 'e1', timestamp: '2026-06-25T00:00:01Z', type: 'llm_call', outcome: 'success', payload: { messages_count: 1 }, tokens: { input: 10, output: 20 } }
  ]);
  assert.deepEqual(validateTokensPlacement(doc), []);
});

test('llm_call missing tokens is flagged', () => {
  const doc = makeDoc([
    { id: 'e1', timestamp: '2026-06-25T00:00:01Z', type: 'llm_call', outcome: 'success', payload: { messages_count: 1 } }
  ]);
  const errors = validateTokensPlacement(doc);
  assert.ok(errors.some(e => e.code === ErrorCode.LLM_CALL_MISSING_TOKENS));
});

test('read_file with tokens is flagged', () => {
  const doc = makeDoc([
    { id: 'e1', timestamp: '2026-06-25T00:00:01Z', type: 'read_file', outcome: 'success', payload: { path: '/a' }, tokens: { input: 10, output: 20 } }
  ]);
  const errors = validateTokensPlacement(doc);
  assert.ok(errors.some(e => e.code === ErrorCode.NON_LLM_CALL_WITH_TOKENS));
});

test('extension event with tokens is flagged', () => {
  const doc = makeDoc([
    { id: 'e1', timestamp: '2026-06-25T00:00:01Z', type: 'ext:claude-code:plan-tool', outcome: 'success', payload: {}, tokens: { input: 10, output: 20 } }
  ]);
  const errors = validateTokensPlacement(doc);
  assert.ok(errors.some(e => e.code === ErrorCode.NON_LLM_CALL_WITH_TOKENS));
});

test('read_file without tokens passes', () => {
  const doc = makeDoc([
    { id: 'e1', timestamp: '2026-06-25T00:00:01Z', type: 'read_file', outcome: 'success', payload: { path: '/a' } }
  ]);
  assert.deepEqual(validateTokensPlacement(doc), []);
});
