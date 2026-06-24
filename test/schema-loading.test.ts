import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadSchemas, getValidator } from '../src/validator/schema-loader.js';

test('loadSchemas returns an ajv instance with top-level schema compiled', () => {
  const ajv = loadSchemas();
  const validate = ajv.getSchema('https://agent-replay.org/schemas/0.1.0/agent-replay.schema.json');
  // 我们的验证器应该能通过劫持的 getSchema 返回
  assert.ok(validate);
});

test('loadSchemas registers all 8 payload schemas', () => {
  const ajv = loadSchemas();
  const types = ['read_file', 'edit_file', 'search_code', 'run_test', 'open_browser', 'call_api', 'llm_call', 'decision'];
  for (const t of types) {
    const id = `https://agent-replay.org/schemas/0.1.0/events/${t}.schema.json`;
    assert.ok(ajv.getSchema(id), `missing payload schema for ${t}`);
  }
});

test('loadSchemas resolves $ref from top-level to payload schema', () => {
  const ajv = loadSchemas();
  const validate = ajv.getSchema('https://agent-replay.org/schemas/0.1.0/agent-replay.schema.json');
  assert.ok(validate, 'validator not found');
  // A minimal valid read_file document — if $ref resolution is broken, validate fails
  const doc = {
    schema_version: '0.1.0',
    session: { id: 's1', agent: 'claude-code', agent_version: '1.0.0', model: 'm', started_at: '2026-06-25T00:00:00Z' },
    events: [
      { id: 'e1', timestamp: '2026-06-25T00:00:01Z', type: 'read_file', outcome: 'success', payload: { path: '/a.txt' } }
    ]
  };
  const valid = validate(doc);
  assert.equal(valid, true, `expected valid, got errors: ${JSON.stringify(validate.errors)}`);
});

test('loadSchemas rejects unknown core type', () => {
  const ajv = loadSchemas();
  const validate = ajv.getSchema('https://agent-replay.org/schemas/0.1.0/agent-replay.schema.json');
  assert.ok(validate, 'validator not found');
  const doc = {
    schema_version: '0.1.0',
    session: { id: 's1', agent: 'a', agent_version: '1', model: 'm', started_at: '2026-06-25T00:00:00Z' },
    events: [
      { id: 'e1', timestamp: '2026-06-25T00:00:01Z', type: 'not_a_type', outcome: 'success', payload: {} }
    ]
  };
  const valid = validate(doc);
  assert.equal(valid, false);
});
