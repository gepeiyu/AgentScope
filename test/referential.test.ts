import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateReferential } from '../src/validator/referential';
import { ErrorCode } from '../src/validator/types';

function baseDoc(overrides: Record<string, unknown> = {}) {
  return {
    schema_version: '0.1.0',
    session: { id: 's1', agent: 'a', agent_version: '1', model: 'm', started_at: '2026-06-25T00:00:00Z' },
    events: [
      { id: 'e1', timestamp: '2026-06-25T00:00:01Z', type: 'read_file', outcome: 'success', payload: { path: '/a' } }
    ],
    ...overrides
  };
}

test('valid document with no cross-references returns no errors', () => {
  const errors = validateReferential(baseDoc());
  assert.deepEqual(errors, []);
});

test('duplicate event id is flagged', () => {
  const doc = baseDoc({
    events: [
      { id: 'e1', timestamp: '2026-06-25T00:00:01Z', type: 'read_file', outcome: 'success', payload: { path: '/a' } },
      { id: 'e1', timestamp: '2026-06-25T00:00:02Z', type: 'read_file', outcome: 'success', payload: { path: '/b' } }
    ]
  });
  const errors = validateReferential(doc);
  assert.ok(errors.some(e => e.code === ErrorCode.DUPLICATE_EVENT_ID));
});

test('orphan action_id on event is flagged', () => {
  const doc = baseDoc({
    events: [
      { id: 'e1', timestamp: '2026-06-25T00:00:01Z', type: 'read_file', outcome: 'success', payload: { path: '/a' }, action_id: 'act_99' }
    ]
  });
  const errors = validateReferential(doc);
  assert.ok(errors.some(e => e.code === ErrorCode.ORPHAN_ACTION_ID));
});

test('orphan decision_id on event is flagged', () => {
  const doc = baseDoc({
    events: [
      { id: 'e1', timestamp: '2026-06-25T00:00:01Z', type: 'read_file', outcome: 'success', payload: { path: '/a' }, decision_id: 'dec_99' }
    ]
  });
  const errors = validateReferential(doc);
  assert.ok(errors.some(e => e.code === ErrorCode.ORPHAN_DECISION_ID));
});

test('orphan parent_event_id is flagged', () => {
  const doc = baseDoc({
    events: [
      { id: 'e1', timestamp: '2026-06-25T00:00:01Z', type: 'read_file', outcome: 'success', payload: { path: '/a' }, parent_event_id: 'e_missing' }
    ]
  });
  const errors = validateReferential(doc);
  assert.ok(errors.some(e => e.code === ErrorCode.ORPHAN_PARENT_EVENT_ID));
});

test('orphan event_id in action.event_ids is flagged', () => {
  const doc = baseDoc({
    actions: [{ id: 'act_1', type: 'debug', event_ids: ['e_missing'] }]
  });
  const errors = validateReferential(doc);
  assert.ok(errors.some(e => e.code === ErrorCode.ORPHAN_EVENT_ID_IN_ACTION));
});

test('circular parent chain A->B->A is flagged', () => {
  const doc = baseDoc({
    events: [
      { id: 'a', timestamp: '2026-06-25T00:00:01Z', type: 'read_file', outcome: 'success', payload: { path: '/a' }, parent_event_id: 'b' },
      { id: 'b', timestamp: '2026-06-25T00:00:02Z', type: 'read_file', outcome: 'success', payload: { path: '/b' }, parent_event_id: 'a' }
    ]
  });
  const errors = validateReferential(doc);
  assert.ok(errors.some(e => e.code === ErrorCode.CIRCULAR_PARENT), `errors: ${JSON.stringify(errors)}`);
});

test('circular parent chain A->B->C->A is flagged', () => {
  const doc = baseDoc({
    events: [
      { id: 'a', timestamp: '2026-06-25T00:00:01Z', type: 'read_file', outcome: 'success', payload: { path: '/a' }, parent_event_id: 'c' },
      { id: 'b', timestamp: '2026-06-25T00:00:02Z', type: 'read_file', outcome: 'success', payload: { path: '/b' }, parent_event_id: 'a' },
      { id: 'c', timestamp: '2026-06-25T00:00:03Z', type: 'read_file', outcome: 'success', payload: { path: '/c' }, parent_event_id: 'b' }
    ]
  });
  const errors = validateReferential(doc);
  assert.ok(errors.some(e => e.code === ErrorCode.CIRCULAR_PARENT));
});

test('valid parent chain a->b (no cycle) passes', () => {
  const doc = baseDoc({
    events: [
      { id: 'b', timestamp: '2026-06-25T00:00:01Z', type: 'read_file', outcome: 'success', payload: { path: '/b' } },
      { id: 'a', timestamp: '2026-06-25T00:00:02Z', type: 'read_file', outcome: 'success', payload: { path: '/a' }, parent_event_id: 'b' }
    ]
  });
  const errors = validateReferential(doc);
  assert.deepEqual(errors, []);
});
