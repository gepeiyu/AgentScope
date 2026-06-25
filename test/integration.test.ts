import { describe, it, before, after } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {
  writeSessionMeta,
  appendEvent,
  readAllEvents,
  readSessionMeta
} from '../src/adapters/claude-code/state-store.js';
import { parseTranscript } from '../src/adapters/claude-code/transcript-parser.js';
import { normalizeEvents } from '../src/adapters/claude-code/normalizer.js';
import { emitDocument } from '../src/adapters/claude-code/emitter.js';
import type { RawEvent, SessionState } from '../src/adapters/claude-code/types.js';

describe('integration', () => {
  let tempDir: string;
  let originalCwd: string;

  before(() => {
    originalCwd = process.cwd();
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'integration-test-'));
    process.chdir(tempDir);

    // 创建测试 transcript
    const transcript = {
      messages: [
        {
          role: 'user',
          content: 'Build a simple calculator',
          timestamp: '2024-01-01T00:00:00.000Z'
        },
        {
          role: 'assistant',
          content: 'I will help you build a calculator...',
          timestamp: '2024-01-01T00:00:01.000Z',
          usage: { input_tokens: 20, output_tokens: 30 }
        }
      ]
    };
    fs.writeFileSync('transcript.json', JSON.stringify(transcript, null, 2), 'utf8');
  });

  after(() => {
    process.chdir(originalCwd);
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('should run full end-to-end workflow', () => {
    const sessionId = 'integration-test-session';

    // 1. SessionStart
    const session: SessionState = {
      id: sessionId,
      agent: 'claude-code',
      agent_version: '1.0.0',
      model: 'claude-3-opus',
      started_at: '2024-01-01T00:00:00.000Z',
      transcript_path: 'transcript.json'
    };
    writeSessionMeta(session);

    // 2. 模拟一系列工具调用
    const events: RawEvent[] = [
      {
        phase: 'pre',
        tool_name: 'Read',
        tool_input: { file_path: '/package.json' },
        timestamp: '2024-01-01T00:00:01.000Z',
        session_id: sessionId
      },
      {
        phase: 'post',
        tool_name: 'Read',
        exit_code: 0,
        timestamp: '2024-01-01T00:00:02.000Z',
        session_id: sessionId
      },
      {
        phase: 'pre',
        tool_name: 'Edit',
        tool_input: {
          file_path: '/index.js',
          old_string: '',
          new_string: 'console.log("Hello");'
        },
        timestamp: '2024-01-01T00:00:03.000Z',
        session_id: sessionId
      },
      {
        phase: 'post',
        tool_name: 'Edit',
        exit_code: 0,
        timestamp: '2024-01-01T00:00:04.000Z',
        session_id: sessionId
      },
      {
        phase: 'pre',
        tool_name: 'Bash',
        tool_input: { command: 'npm test' },
        timestamp: '2024-01-01T00:00:05.000Z',
        session_id: sessionId
      },
      {
        phase: 'post',
        tool_name: 'Bash',
        exit_code: 0,
        timestamp: '2024-01-01T00:00:10.000Z',
        session_id: sessionId
      },
      {
        phase: 'pre',
        tool_name: 'Glob',
        tool_input: { pattern: '*.js' },
        timestamp: '2024-01-01T00:00:11.000Z',
        session_id: sessionId
      }
      // post 缺失：应该标记为 cancelled
    ];

    for (const event of events) {
      appendEvent(sessionId, event);
    }

    // 3. Stop：读取、解析、归一化、输出
    const savedSession = readSessionMeta(sessionId)!;
    savedSession.ended_at = '2024-01-01T00:10:00.000Z';

    const rawEvents = readAllEvents(sessionId);
    const transcriptResult = parseTranscript(savedSession.transcript_path);
    if (transcriptResult.goal) {
      savedSession.goal = transcriptResult.goal;
    }

    const normalizedEvents = normalizeEvents(rawEvents, transcriptResult.llm_calls);
    const result = emitDocument(savedSession, normalizedEvents);

    // 4. 验证结果
    assert.strictEqual(result.success, true);
    assert.ok(result.outputPath);

    // 验证文档内容
    const docContent = fs.readFileSync(result.outputPath!, 'utf8');
    const doc = JSON.parse(docContent);

    assert.strictEqual(doc.schema_version, '0.1.0');
    assert.strictEqual(doc.session.goal, 'Build a simple calculator');
    assert.strictEqual(doc.events.length, 5); // 4 个工具 + 1 个 llm_call

    // 验证事件类型
    const eventTypes = doc.events.map((e: any) => e.type);
    assert.ok(eventTypes.includes('read_file'));
    assert.ok(eventTypes.includes('edit_file'));
    assert.ok(eventTypes.includes('run_test'));
    assert.ok(eventTypes.includes('search_code'));
    assert.ok(eventTypes.includes('llm_call'));

    // 验证 cancelled 事件
    const cancelledEvent = doc.events.find((e: any) => e.type === 'search_code');
    assert.strictEqual(cancelledEvent.outcome, 'cancelled');
  });
});
