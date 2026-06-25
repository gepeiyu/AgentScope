import { describe, it } from 'node:test';
import assert from 'node:assert';
import { mapToolName, isTestCommand } from '../src/adapters/claude-code/tool-mapping.js';

describe('tool-mapping', () => {
  describe('mapToolName', () => {
    it('should map Read to read_file', () => {
      assert.strictEqual(mapToolName('Read'), 'read_file');
    });

    it('should map Edit to edit_file', () => {
      assert.strictEqual(mapToolName('Edit'), 'edit_file');
    });

    it('should map Write to edit_file', () => {
      assert.strictEqual(mapToolName('Write'), 'edit_file');
    });

    it('should map Glob to search_code', () => {
      assert.strictEqual(mapToolName('Glob'), 'search_code');
    });

    it('should map Grep to search_code', () => {
      assert.strictEqual(mapToolName('Grep'), 'search_code');
    });

    it('should map WebFetch to open_browser', () => {
      assert.strictEqual(mapToolName('WebFetch'), 'open_browser');
    });

    it('should map WebSearch to open_browser', () => {
      assert.strictEqual(mapToolName('WebSearch'), 'open_browser');
    });

    it('should map Task to extension type', () => {
      assert.strictEqual(mapToolName('Task'), 'ext:claude-code:task');
    });

    it('should map Plan to extension type', () => {
      assert.strictEqual(mapToolName('Plan'), 'ext:claude-code:plan-tool');
    });

    it('should map unknown tools to extension type', () => {
      assert.strictEqual(mapToolName('UnknownTool'), 'ext:claude-code:unknowntool');
    });

    it('should handle empty tool name', () => {
      assert.strictEqual(mapToolName(''), 'ext:claude-code:');
    });
  });

  describe('isTestCommand', () => {
    it('should detect npm test', () => {
      assert.strictEqual(isTestCommand('npm test'), true);
    });

    it('should detect npx jest', () => {
      assert.strictEqual(isTestCommand('npx jest'), true);
    });

    it('should detect pytest', () => {
      assert.strictEqual(isTestCommand('pytest tests/'), true);
    });

    it('should detect cargo test', () => {
      assert.strictEqual(isTestCommand('cargo test --release'), true);
    });

    it('should detect go test', () => {
      assert.strictEqual(isTestCommand('go test ./...'), true);
    });

    it('should not detect regular commands', () => {
      assert.strictEqual(isTestCommand('npm install'), false);
      assert.strictEqual(isTestCommand('node script.js'), false);
      assert.strictEqual(isTestCommand('ls -la'), false);
    });

    it('should handle empty command', () => {
      assert.strictEqual(isTestCommand(''), false);
    });
  });
});
