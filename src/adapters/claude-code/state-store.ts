// src/adapters/claude-code/state-store.ts

import fs from 'node:fs';
import path from 'node:path';
import type { RawEvent, SessionState } from './types.js';

const REPLAY_SESSIONS_DIR = './replay-sessions';

function ensureSessionsDir(): void {
  if (!fs.existsSync(REPLAY_SESSIONS_DIR)) {
    fs.mkdirSync(REPLAY_SESSIONS_DIR, { recursive: true });
  }
}

function getEventsPath(sessionId: string): string {
  return path.join(REPLAY_SESSIONS_DIR, `${sessionId}.events.ndjson`);
}

function getSessionMetaPath(sessionId: string): string {
  return path.join(REPLAY_SESSIONS_DIR, `${sessionId}.session.json`);
}

/**
 * 追加原始事件到 NDJSON 文件
 */
export function appendEvent(sessionId: string, event: RawEvent): void {
  ensureSessionsDir();
  const eventsPath = getEventsPath(sessionId);
  const line = JSON.stringify(event) + '\n';
  fs.appendFileSync(eventsPath, line, 'utf8');
}

/**
 * 读取所有原始事件
 */
export function readAllEvents(sessionId: string): RawEvent[] {
  const eventsPath = getEventsPath(sessionId);
  if (!fs.existsSync(eventsPath)) {
    return [];
  }

  const content = fs.readFileSync(eventsPath, 'utf8');
  const lines = content.trim().split('\n').filter(line => line.trim());
  return lines.map(line => JSON.parse(line) as RawEvent);
}

/**
 * 写入 session 元数据
 */
export function writeSessionMeta(session: SessionState): void {
  ensureSessionsDir();
  const metaPath = getSessionMetaPath(session.id);
  fs.writeFileSync(metaPath, JSON.stringify(session, null, 2), 'utf8');
}

/**
 * 读取 session 元数据
 */
export function readSessionMeta(sessionId: string): SessionState | undefined {
  const metaPath = getSessionMetaPath(sessionId);
  if (!fs.existsSync(metaPath)) {
    return undefined;
  }
  const content = fs.readFileSync(metaPath, 'utf8');
  return JSON.parse(content) as SessionState;
}

/**
 * 删除 session 状态文件（清理用）
 */
export function cleanupSession(sessionId: string): void {
  const eventsPath = getEventsPath(sessionId);
  const metaPath = getSessionMetaPath(sessionId);

  if (fs.existsSync(eventsPath)) fs.unlinkSync(eventsPath);
  if (fs.existsSync(metaPath)) fs.unlinkSync(metaPath);
}
