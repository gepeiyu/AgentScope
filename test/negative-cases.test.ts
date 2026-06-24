import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateDocument } from '../src/validator/index';
import { ErrorCode } from '../src/validator/types';

const __dirname = dirname(fileURLToPath(import.meta.url));
const invalidDir = resolve(__dirname, 'fixtures', 'invalid');

// 文件名 -> 至少应包含的预期错误码（来自 README.md 映射表）
const expectedErrorCodes: Record<string, string> = {
  'duplicate-event-id.json': ErrorCode.DUPLICATE_EVENT_ID,
  'orphan-action-id.json': ErrorCode.ORPHAN_ACTION_ID,
  'orphan-decision-id.json': ErrorCode.ORPHAN_DECISION_ID,
  'orphan-parent-event-id.json': ErrorCode.ORPHAN_PARENT_EVENT_ID,
  'orphan-event-id-in-action.json': ErrorCode.ORPHAN_EVENT_ID_IN_ACTION,
  'circular-parent.json': ErrorCode.CIRCULAR_PARENT,
  'llm-call-missing-tokens.json': ErrorCode.LLM_CALL_MISSING_TOKENS,
  'non-llm-call-with-tokens.json': ErrorCode.NON_LLM_CALL_WITH_TOKENS,
  'malformed-ext-type.json': ErrorCode.SCHEMA_VIOLATION,
  'unknown-core-type.json': ErrorCode.SCHEMA_VIOLATION,
  'missing-required-payload-field.json': ErrorCode.SCHEMA_VIOLATION,
};

test('all invalid fixtures fail validation with expected error code', () => {
  const files = readdirSync(invalidDir).filter(f => f.endsWith('.json'));
  assert.equal(files.length, 11, `expected 11 invalid fixtures, found ${files.length}`);

  for (const f of files) {
    const doc = JSON.parse(readFileSync(resolve(invalidDir, f), 'utf8'));
    const errors = validateDocument(doc);
    assert.ok(errors.length > 0, `${f} should fail validation but got no errors`);

    const expectedCode = expectedErrorCodes[f];
    assert.ok(expectedCode, `${f} has no expected error code mapping — update the test`);
    const codes = errors.map(e => e.code);
    assert.ok(
      codes.includes(expectedCode),
      `${f} expected error code ${expectedCode} but got: ${JSON.stringify(codes)}`
    );
  }
});

test('no unexpected files in invalid fixtures dir', () => {
  const files = readdirSync(invalidDir).filter(f => f.endsWith('.json'));
  for (const f of files) {
    assert.ok(expectedErrorCodes[f], `${f} is not in the expected mapping — add it or remove the file`);
  }
});
