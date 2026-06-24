/**
 * 校验错误类型。code 用于测试断言匹配预期错误类型。
 */
export interface ValidationError {
  /** 错误码，用于测试断言。枚举值见下方 ErrorCode 常量。 */
  code: string;
  /** 人类可读错误信息。 */
  message: string;
  /** 错误发生的 JSON 指针路径，如 "/events/0"。 */
  path: string;
}

/**
 * 错误码常量。校验器返回的 ValidationError.code 必须是这些值之一。
 */
export const ErrorCode = {
  // 结构校验（来自 ajv）
  SCHEMA_VIOLATION: 'SCHEMA_VIOLATION',
  // 引用完整性
  DUPLICATE_EVENT_ID: 'DUPLICATE_EVENT_ID',
  ORPHAN_ACTION_ID: 'ORPHAN_ACTION_ID',
  ORPHAN_DECISION_ID: 'ORPHAN_DECISION_ID',
  ORPHAN_PARENT_EVENT_ID: 'ORPHAN_PARENT_EVENT_ID',
  ORPHAN_EVENT_ID_IN_ACTION: 'ORPHAN_EVENT_ID_IN_ACTION',
  CIRCULAR_PARENT: 'CIRCULAR_PARENT',
  // tokens 放置
  LLM_CALL_MISSING_TOKENS: 'LLM_CALL_MISSING_TOKENS',
  NON_LLM_CALL_WITH_TOKENS: 'NON_LLM_CALL_WITH_TOKENS',
} as const;

/**
 * Agent Replay 文档的最小类型（结构校验后的形状）。校验器接受 unknown，
 * 此类型仅用于内部消费文档字段时的类型提示。
 */
export interface AgentReplayDocument {
  schema_version: string;
  session: {
    id: string;
    agent: string;
    agent_version: string;
    model: string;
    started_at: string;
    ended_at?: string;
    goal?: string;
  };
  events: Array<Record<string, unknown>>;
  actions?: Array<{
    id: string;
    type: string;
    event_ids: string[];
    decision_id?: string;
  }>;
  decisions?: Array<{
    id: string;
    chosen: string;
    rejected?: string[];
    rationale?: string;
    timestamp?: string;
  }>;
}
