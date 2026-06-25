// src/adapters/claude-code/normalizer.ts

import { mapToolName, getBashEventType } from './tool-mapping.js';
import type { RawEvent, NormalizedEvent, TranscriptLLMCall } from './types.js';

interface PrePostPair {
  pre: RawEvent;
  post?: RawEvent;
}

/**
 * 计算 unified diff（简化版）
 */
export function computeDiff(oldStr: string | undefined, newStr: string | undefined): string {
  const oldLines = (oldStr || '').split('\n');
  const newLines = (newStr || '').split('\n');

  const diffLines: string[] = [];
  diffLines.push('--- old');
  diffLines.push('+++ new');

  // 简化的 diff：只显示全部行，标记差异
  const maxLines = Math.max(oldLines.length, newLines.length);
  for (let i = 0; i < maxLines; i++) {
    const oldLine = oldLines[i];
    const newLine = newLines[i];

    if (oldLine === newLine) {
      diffLines.push(` ${oldLine || ''}`);
    } else {
      if (oldLine !== undefined) diffLines.push(`-${oldLine}`);
      if (newLine !== undefined) diffLines.push(`+${newLine}`);
    }
  }

  return diffLines.join('\n');
}

/**
 * 从 exit code 派生 outcome
 */
export function deriveOutcome(exitCode: number | undefined): 'success' | 'failure' | 'cancelled' {
  if (exitCode === undefined) return 'success';
  return exitCode === 0 ? 'success' : 'failure';
}

/**
 * 配对 PreToolUse 和 PostToolUse 事件
 */
export function pairPrePostEvents(events: RawEvent[]): PrePostPair[] {
  const pairs: PrePostPair[] = [];
  const pendingPres: RawEvent[] = [];

  for (const event of events) {
    if (event.phase === 'pre') {
      pendingPres.push(event);
    } else if (event.phase === 'post') {
      // 找到匹配的 pre（同 tool_name，最近的）
      let preIndex = -1;
      for (let i = pendingPres.length - 1; i >= 0; i--) {
        if (pendingPres[i].tool_name === event.tool_name) {
          preIndex = i;
          break;
        }
      }
      if (preIndex !== -1) {
        pairs.push({
          pre: pendingPres[preIndex],
          post: event
        });
        pendingPres.splice(preIndex, 1);
      }
    }
  }

  // 未配对的 pre 标记为 cancelled
  for (const pre of pendingPres) {
    pairs.push({ pre, post: undefined });
  }

  // 按时间排序
  pairs.sort((a, b) => a.pre.timestamp.localeCompare(b.pre.timestamp));
  return pairs;
}

/**
 * 分配顺序 event ID
 */
export function assignEventIds(events: NormalizedEvent[]): NormalizedEvent[] {
  return events.map((event, index) => ({
    ...event,
    id: `evt_${String(index + 1).padStart(4, '0')}`
  }));
}

/**
 * 塑造 payload（按事件类型）
 */
function shapePayload(eventType: string, pre: RawEvent, post?: RawEvent): Record<string, unknown> {
  const toolInput = pre.tool_input || {};

  switch (eventType) {
    case 'read_file':
      const result: Record<string, unknown> = {
        path: (toolInput as any).file_path || ''
      };
      if (typeof (toolInput as any).content === 'string') {
        result.bytes = (toolInput as any).content.length;
      }
      return result;

    case 'edit_file':
      return {
        path: (toolInput as any).file_path || '',
        diff: computeDiff((toolInput as any).old_string, (toolInput as any).new_string)
      };

    case 'search_code':
      return {
        query: (toolInput as any).pattern || (toolInput as any).query || '',
        scope: (toolInput as any).path || undefined
      };

    case 'run_test':
      return {
        command: (toolInput as any).command || '',
        exit_code: post?.exit_code
      };

    case 'open_browser':
      return {
        url: (toolInput as any).url || '',
        purpose: (toolInput as any).purpose || undefined
      };

    case 'call_api':
      return {
        endpoint: 'bash',
        method: 'POST',
        status_code: post?.exit_code
      };

    default:
      // 扩展类型：透传原始 input
      return { ...toolInput };
  }
}

/**
 * 从 transcript LLM calls 创建 llm_call 事件
 */
function createLLMCallEvents(llmCalls: TranscriptLLMCall[]): NormalizedEvent[] {
  return llmCalls.map((call, index) => ({
    id: '', // 稍后分配
    timestamp: call.timestamp,
    type: 'llm_call',
    outcome: 'success',
    payload: { messages_count: llmCalls.length },
    tokens: {
      input: call.input_tokens,
      output: call.output_tokens,
      cache_read: call.cache_read_tokens,
      cache_write: call.cache_write_tokens,
      cost_usd: call.cost_usd
    }
  }));
}

/**
 * 归一化所有事件
 */
export function normalizeEvents(rawEvents: RawEvent[], llmCalls: TranscriptLLMCall[]): NormalizedEvent[] {
  // 1. 配对 pre/post 事件
  const pairs = pairPrePostEvents(rawEvents.filter(e => e.phase === 'pre' || e.phase === 'post'));

  // 2. 从配对创建归一化事件
  const normalizedFromHooks: NormalizedEvent[] = pairs.map(pair => {
    const toolName = pair.pre.tool_name || '';
    let eventType = mapToolName(toolName);

    // Bash 特殊处理
    if (toolName === 'Bash') {
      const command = (pair.pre.tool_input as any)?.command;
      eventType = getBashEventType(command);
    }

    const outcome = pair.post
      ? deriveOutcome(pair.post.exit_code)
      : 'cancelled';

    return {
      id: '',
      timestamp: pair.pre.timestamp,
      type: eventType,
      outcome,
      payload: shapePayload(eventType, pair.pre, pair.post)
    };
  });

  // 3. 创建 llm_call 事件
  const llmCallEvents = createLLMCallEvents(llmCalls);

  // 4. 合并所有事件并按时间排序
  const allEvents = [...normalizedFromHooks, ...llmCallEvents];
  allEvents.sort((a, b) => a.timestamp.localeCompare(b.timestamp));

  // 5. 分配顺序 ID
  return assignEventIds(allEvents);
}
