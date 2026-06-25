/**
 * Hook 原始事件（PreToolUse 或 PostToolUse）
 */
export interface RawEvent {
  phase: 'pre' | 'post' | 'session_start' | 'stop';
  tool_name?: string;
  tool_input?: Record<string, unknown>;
  exit_code?: number;
  response?: unknown;
  timestamp: string;
  session_id?: string;
  transcript_path?: string;
  agent?: string;
  agent_version?: string;
  model?: string;
  pending_id?: string;
  [key: string]: unknown; // 允许未知字段
}

/**
 * 归一化后的事件（符合 agent-replay.json  schema）
 */
export interface NormalizedEvent {
  id: string;
  timestamp: string;
  type: string;
  outcome: 'success' | 'failure' | 'cancelled';
  payload?: Record<string, unknown>;
  action_id?: string;
  decision_id?: string;
  parent_event_id?: string;
  tokens?: {
    input: number;
    output: number;
    cache_read?: number;
    cache_write?: number;
    cost_usd?: number;
  };
}

/**
 * Session 状态
 */
export interface SessionState {
  id: string;
  agent: string;
  agent_version: string;
  model: string;
  started_at: string;
  ended_at?: string;
  goal?: string;
  transcript_path?: string;
}

/**
 * LLM call 从 transcript 解析出的原始数据
 */
export interface TranscriptLLMCall {
  timestamp: string;
  input_tokens: number;
  output_tokens: number;
  cache_read_tokens?: number;
  cache_write_tokens?: number;
  cost_usd?: number;
}

/**
 * Transcript 解析结果
 */
export interface TranscriptParseResult {
  goal?: string;
  llm_calls: TranscriptLLMCall[];
}
