// src/adapters/claude-code/hook-entry.ts

import {
  appendEvent,
  readAllEvents,
  writeSessionMeta,
  readSessionMeta
} from './state-store.js';
import { parseTranscript } from './transcript-parser.js';
import { normalizeEvents } from './normalizer.js';
import { emitDocument } from './emitter.js';
import type { RawEvent, SessionState } from './types.js';

/**
 * 生成 UUID v4（回退用）
 */
function generateUUID(): string {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = Math.random() * 16 | 0;
    const v = c === 'x' ? r : (r & 0x3 | 0x8);
    return v.toString(16);
  });
}

/**
 * 从 stdin 读取 JSON
 */
async function readStdin(): Promise<string> {
  return new Promise((resolve, reject) => {
    let buffer = '';
    process.stdin.on('data', (chunk) => {
      buffer += chunk;
    });
    process.stdin.on('end', () => {
      resolve(buffer);
    });
    process.stdin.on('error', reject);
  });
}

/**
 * 宽容解析：字段缺失时使用默认值并警告
 */
function parseHookInput(input: string): RawEvent {
  try {
    const parsed = JSON.parse(input) as Partial<RawEvent>;

    // 确保必需字段有默认值
    const event: RawEvent = {
      phase: parsed.phase || 'stop',
      timestamp: parsed.timestamp || new Date().toISOString(),
      ...parsed
    };

    // 警告缺失字段
    if (!parsed.session_id) {
      console.warn('[hook-entry] Warning: session_id missing, will generate UUID');
    }
    if (!parsed.timestamp) {
      console.warn('[hook-entry] Warning: timestamp missing, using current time');
    }

    return event;
  } catch (error) {
    console.error('[hook-entry] Failed to parse hook input:', error);
    // 返回最小有效事件
    return {
      phase: 'stop',
      timestamp: new Date().toISOString()
    };
  }
}

/**
 * 处理 SessionStart hook
 */
function handleSessionStart(event: RawEvent): void {
  const sessionId = event.session_id || generateUUID();

  const session: SessionState = {
    id: sessionId,
    agent: event.agent || 'claude-code',
    agent_version: event.agent_version || 'unknown',
    model: event.model || 'unknown',
    started_at: event.timestamp,
    transcript_path: event.transcript_path
  };

  writeSessionMeta(session);
  appendEvent(sessionId, { ...event, session_id: sessionId });

  console.log(`[hook-entry] Session started: ${sessionId}`);
}

/**
 * 处理 PreToolUse / PostToolUse hook
 */
function handleToolEvent(event: RawEvent): void {
  const sessionId = event.session_id || generateUUID();
  appendEvent(sessionId, { ...event, session_id: sessionId });

  if (event.phase === 'pre') {
    console.log(`[hook-entry] Pre tool use: ${event.tool_name}`);
  } else {
    console.log(`[hook-entry] Post tool use: ${event.tool_name}, exit=${event.exit_code}`);
  }
}

/**
 * 处理 Stop hook（组装并输出文档）
 */
function handleStop(event: RawEvent): void {
  const sessionId = event.session_id || generateUUID();

  // 1. 读取 session 元数据
  let session = readSessionMeta(sessionId);
  if (!session) {
    console.warn('[hook-entry] Warning: No session meta found, creating minimal');
    session = {
      id: sessionId,
      agent: 'claude-code',
      agent_version: 'unknown',
      model: 'unknown',
      started_at: event.timestamp
    };
  }

  // 2. 更新 ended_at
  session.ended_at = event.timestamp;

  // 3. 读取所有原始事件
  const rawEvents = readAllEvents(sessionId);

  // 4. 解析 transcript
  const transcriptResult = parseTranscript(session.transcript_path);
  if (transcriptResult.goal) {
    session.goal = transcriptResult.goal;
  }

  // 5. 归一化事件
  const normalizedEvents = normalizeEvents(rawEvents, transcriptResult.llm_calls);

  // 6. 输出文档
  const result = emitDocument(session, normalizedEvents);

  if (!result.success) {
    process.exit(1);
  }
}

/**
 * 主入口
 */
async function main(): Promise<void> {
  const input = await readStdin();
  const event = parseHookInput(input);
  const sessionId = event.session_id || generateUUID();

  switch (event.phase) {
    case 'session_start':
      handleSessionStart(event);
      break;

    case 'pre':
    case 'post':
      handleToolEvent(event);
      break;

    case 'stop':
      handleStop(event);
      break;

    default:
      console.warn(`[hook-entry] Unknown phase: ${event.phase}`);
      // 也记录下来
      appendEvent(sessionId, event);
  }
}

main().catch((error) => {
  console.error('[hook-entry] Unhandled error:', error);
  process.exit(1);
});
