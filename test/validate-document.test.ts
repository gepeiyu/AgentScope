import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateDocument } from '../src/validator/index';
import { ErrorCode } from '../src/validator/types';

test('valid minimal document returns no errors', () => {
  const doc = {
    schema_version: '0.1.0',
    session: { id: 's1', agent: 'claude-code', agent_version: '1.0.0', model: 'm', started_at: '2026-06-25T00:00:00Z' },
    events: [
      { id: 'e1', timestamp: '2026-06-25T00:00:01Z', type: 'read_file', outcome: 'success', payload: { path: '/a.txt' } }
    ]
  };
  assert.deepEqual(validateDocument(doc), []);
});

test('document with schema violation returns SCHEMA_VIOLATION errors', () => {
  const doc = {
    schema_version: '0.1.0',
    session: { id: 's1', agent: 'a', agent_version: '1', model: 'm', started_at: '2026-06-25T00:00:00Z' },
    events: [
      { id: 'e1', timestamp: '2026-06-25T00:00:01Z', type: 'read_file', outcome: 'success', payload: {} }
    ]
  };
  const errors = validateDocument(doc);
  assert.ok(errors.some(e => e.code === ErrorCode.SCHEMA_VIOLATION));
});

test('document with referential error returns both schema (if any) and referential errors (non-short-circuit)', () => {
  const doc = {
    schema_version: '0.1.0',
    session: { id: 's1', agent: 'a', agent_version: '1', model: 'm', started_at: '2026-06-25T00:00:00Z' },
    events: [
      { id: 'e1', timestamp: '2026-06-25T00:00:01Z', type: 'read_file', outcome: 'success', payload: { path: '/a' }, action_id: 'act_missing' }
    ]
  };
  const errors = validateDocument(doc);
  assert.ok(errors.some(e => e.code === ErrorCode.ORPHAN_ACTION_ID));
});

test('document with tokens placement error returns tokens error (non-short-circuit)', () => {
  const doc = {
    schema_version: '0.1.0',
    session: { id: 's1', agent: 'a', agent_version: '1', model: 'm', started_at: '2026-06-25T00:00:00Z' },
    events: [
      { id: 'e1', timestamp: '2026-06-25T00:00:01Z', type: 'read_file', outcome: 'success', payload: { path: '/a' }, tokens: { input: 1, output: 2 } }
    ]
  };
  const errors = validateDocument(doc);
  assert.ok(errors.some(e => e.code === ErrorCode.NON_LLM_CALL_WITH_TOKENS));
});
