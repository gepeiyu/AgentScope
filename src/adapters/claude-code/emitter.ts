// src/adapters/claude-code/emitter.ts

import fs from 'node:fs';
import path from 'node:path';
import { validateDocument } from '../../validator/index.js';
import type { SessionState, NormalizedEvent } from './types.js';

const REPLAY_SESSIONS_DIR = './replay-sessions';
const SCHEMA_VERSION = '0.1.0';

interface AgentReplayDocument {
  schema_version: string;
  session: SessionState;
  events: NormalizedEvent[];
  actions?: unknown[];
  decisions?: unknown[];
}

interface EmitResult {
  success: boolean;
  outputPath?: string;
  errors: string[];
}

function ensureSessionsDir(): void {
  if (!fs.existsSync(REPLAY_SESSIONS_DIR)) {
    fs.mkdirSync(REPLAY_SESSIONS_DIR, { recursive: true });
  }
}

function getDefaultOutputPath(sessionId: string): string {
  return path.join(REPLAY_SESSIONS_DIR, `${sessionId}.agent-replay.json`);
}

/**
 * 组装 agent-replay.json 文档
 *
 * 仅复制 schema 允许的 session 字段，剥离 transcript_path 等内部状态。
 */
export function assembleDocument(
  session: SessionState,
  events: NormalizedEvent[]
): AgentReplayDocument {
  const sessionOut: SessionState = {
    id: session.id,
    agent: session.agent,
    agent_version: session.agent_version,
    model: session.model,
    started_at: session.started_at
  };
  if (session.ended_at !== undefined) sessionOut.ended_at = session.ended_at;
  if (session.goal !== undefined) sessionOut.goal = session.goal;

  return {
    schema_version: SCHEMA_VERSION,
    session: sessionOut,
    events,
    actions: undefined, // v0.1 暂不实现
    decisions: undefined // v0.1 暂不实现
  };
}

/**
 * 生成并输出文档
 */
export function emitDocument(
  session: SessionState,
  events: NormalizedEvent[],
  customOutputPath?: string
): EmitResult {
  const result: EmitResult = {
    success: false,
    errors: []
  };

  // 1. 组装文档
  const doc = assembleDocument(session, events);

  // 2. 校验文档
  const validationErrors = validateDocument(doc);
  if (validationErrors.length > 0) {
    result.errors = validationErrors.map(e => `${e.code}: ${e.message} (${e.path})`);
    console.error('[emitter] Document validation failed:');
    for (const err of result.errors) {
      console.error(`  - ${err}`);
    }
    return result;
  }

  // 3. 确定输出路径
  const outputPath = customOutputPath || getDefaultOutputPath(session.id);
  result.outputPath = outputPath;

  // 4. 确保目录存在
  ensureSessionsDir();

  // 5. 写入文件
  try {
    fs.writeFileSync(outputPath, JSON.stringify(doc, null, 2), 'utf8');
    result.success = true;
    console.log(`[emitter] Document written to: ${outputPath}`);
  } catch (error) {
    result.errors = [`Failed to write file: ${error}`];
    console.error(`[emitter] ${result.errors[0]}`);
  }

  return result;
}
