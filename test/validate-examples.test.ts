import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateDocument } from '../src/validator/index';

const __dirname = dirname(fileURLToPath(import.meta.url));
const examplesDir = resolve(__dirname, '..', 'examples');

test('all example documents pass validateDocument', () => {
  const files = readdirSync(examplesDir).filter(f => f.endsWith('.json'));
  assert.ok(files.length >= 3, `expected at least 3 examples, found ${files.length}`);
  for (const f of files) {
    const doc = JSON.parse(readFileSync(resolve(examplesDir, f), 'utf8'));
    const errors = validateDocument(doc);
    assert.deepEqual(errors, [], `${f} should be valid but got: ${JSON.stringify(errors)}`);
  }
});

test('minimal-session.json is valid', () => {
  const doc = JSON.parse(readFileSync(resolve(examplesDir, 'minimal-session.json'), 'utf8'));
  assert.deepEqual(validateDocument(doc), []);
});

test('claude-code-session.json is valid', () => {
  const doc = JSON.parse(readFileSync(resolve(examplesDir, 'claude-code-session.json'), 'utf8'));
  assert.deepEqual(validateDocument(doc), []);
});

test('extension-event.json is valid', () => {
  const doc = JSON.parse(readFileSync(resolve(examplesDir, 'extension-event.json'), 'utf8'));
  assert.deepEqual(validateDocument(doc), []);
});
