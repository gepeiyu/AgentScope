import fs from 'node:fs';
import type { TranscriptParseResult, TranscriptLLMCall } from './types.js';

const GOAL_MAX_LENGTH = 500;

interface TranscriptMessage {
  role: 'user' | 'assistant' | 'system';
  content: string;
  timestamp: string;
  usage?: {
    input_tokens: number;
    output_tokens: number;
    cache_creation_input_tokens?: number;
    cache_read_input_tokens?: number;
    cost_usd?: number;
  };
  [key: string]: unknown; // 允许未知字段
}

interface TranscriptData {
  messages: TranscriptMessage[];
  [key: string]: unknown; // 允许未知字段
}

/**
 * 截断 goal 到 500 字符
 */
export function truncateGoal(goal: string | undefined): string | undefined {
  if (!goal) return undefined;
  if (goal.length <= GOAL_MAX_LENGTH) return goal;
  return goal.slice(0, GOAL_MAX_LENGTH);
}

/**
 * 从 transcript 中提取 goal（第一条 user message）
 */
export function extractGoal(transcript: TranscriptData): string | undefined {
  const firstUserMessage = transcript.messages.find(m => m.role === 'user');
  return truncateGoal(firstUserMessage?.content);
}

/**
 * 从 transcript 中提取 LLM calls
 */
function extractLLMCalls(transcript: TranscriptData): TranscriptLLMCall[] {
  const calls: TranscriptLLMCall[] = [];

  for (const message of transcript.messages) {
    if (message.role === 'assistant' && message.usage) {
      calls.push({
        timestamp: message.timestamp,
        input_tokens: message.usage.input_tokens,
        output_tokens: message.usage.output_tokens,
        cache_read_tokens: message.usage.cache_read_input_tokens,
        cache_write_tokens: message.usage.cache_creation_input_tokens,
        cost_usd: message.usage.cost_usd
      });
    }
  }

  return calls;
}

/**
 * 解析 transcript 文件
 */
export function parseTranscript(filePath: string | undefined): TranscriptParseResult {
  const result: TranscriptParseResult = {
    goal: undefined,
    llm_calls: []
  };

  if (!filePath) {
    return result;
  }

  if (!fs.existsSync(filePath)) {
    console.warn(`[transcript-parser] Transcript file not found: ${filePath}`);
    return result;
  }

  try {
    const content = fs.readFileSync(filePath, 'utf8');
    const transcript = JSON.parse(content) as TranscriptData;

    result.goal = extractGoal(transcript);
    result.llm_calls = extractLLMCalls(transcript);
  } catch (error) {
    console.warn(`[transcript-parser] Failed to parse transcript: ${error}`);
  }

  return result;
}
