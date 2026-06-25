import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

describe('hook-entry', () => {
  let tempDir: string;
  let originalCwd: string;
  const fixturesDir = path.join('test', 'fixtures', 'hook-sequence');

  before(() => {
    originalCwd = process.cwd();
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hook-entry-test-'));
    process.chdir(tempDir);

    // 创建测试用的空 transcript
    fs.writeFileSync('transcript.json', JSON.stringify({ messages: [] }), 'utf8');
  });

  beforeEach(() => {
    // 清理 replay-sessions 目录，确保每个测试独立
    const replayDir = path.join(tempDir, 'replay-sessions');
    if (fs.existsSync(replayDir)) {
      fs.rmSync(replayDir, { recursive: true, force: true });
    }
  });

  after(() => {
    process.chdir(originalCwd);
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  function runHook(fixtureName: string): { stdout: string; stderr: string; status: number | null } {
    const fixturePath = path.join(originalCwd, fixturesDir, fixtureName);
    const hookEntryPath = path.join(originalCwd, 'src', 'adapters', 'claude-code', 'hook-entry.ts');

    const input = fs.readFileSync(fixturePath, 'utf8');
    const result = spawnSync('npx tsx ' + hookEntryPath.replace(/\\/g, '/'), {
      input,
      encoding: 'utf8',
      shell: true
    });

    return {
      stdout: result.stdout || '',
      stderr: result.stderr || '',
      status: result.status
    };
  }

  it('should handle session_start hook', () => {
    const result = runHook('session-start.json');
    assert.strictEqual(result.status, 0);

    // 检查状态文件已创建
    const eventsPath = path.join('replay-sessions', 'test-session-123.events.ndjson');
    const metaPath = path.join('replay-sessions', 'test-session-123.session.json');
    assert.ok(fs.existsSync(metaPath));
  });

  it('should handle pre and post hooks', () => {
    runHook('session-start.json');
    runHook('pre-read.json');
    const result = runHook('post-read.json');
    assert.strictEqual(result.status, 0);
  });

  it('should handle stop hook and emit document', () => {
    runHook('session-start.json');
    runHook('pre-read.json');
    runHook('post-read.json');
    const result = runHook('stop.json');
    assert.strictEqual(result.status, 0);

    // 检查最终文档已生成
    const docPath = path.join('replay-sessions', 'test-session-123.agent-replay.json');
    assert.ok(fs.existsSync(docPath));

    const content = fs.readFileSync(docPath, 'utf8');
    const doc = JSON.parse(content);
    assert.strictEqual(doc.schema_version, '0.1.0');
    assert.strictEqual(doc.events.length, 1);
  });

  it('should handle malformed input gracefully', () => {
    const hookEntryPath = path.join(originalCwd, 'src', 'adapters', 'claude-code', 'hook-entry.ts');
    const result = spawnSync('npx tsx ' + hookEntryPath.replace(/\\/g, '/'), {
      input: 'not valid json',
      encoding: 'utf8',
      shell: true
    });

    // 宽容 parser：应该警告但不崩溃（退出码可能非 0）
    assert.ok((result.stderr || '').includes('Failed to parse'));
  });
});
