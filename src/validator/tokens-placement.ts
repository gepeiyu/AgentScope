import { ValidationError, ErrorCode, AgentReplayDocument } from './types';

/**
 * 校验 tokens 放置：仅 llm_call 事件可携带 tokens。
 * JSON Schema 的 if/then/else 难以优雅表达此约束，由本函数负责。
 * 返回所有错误（非短路），空数组 = 通过。
 */
export function validateTokensPlacement(doc: unknown): ValidationError[] {
  const errors: ValidationError[] = [];
  const d = doc as AgentReplayDocument;
  if (!d || !Array.isArray(d.events)) return errors;

  d.events.forEach((ev, i) => {
    const type = ev?.type as string | undefined;
    const hasTokens = ev !== null && typeof ev === 'object' && 'tokens' in ev && ev.tokens !== undefined;
    const basePath = `/events/${i}`;

    if (type === 'llm_call') {
      if (!hasTokens) {
        errors.push({ code: ErrorCode.LLM_CALL_MISSING_TOKENS, message: `llm_call event must include tokens`, path: basePath });
      }
    } else {
      if (hasTokens) {
        errors.push({ code: ErrorCode.NON_LLM_CALL_WITH_TOKENS, message: `tokens field is only allowed on llm_call events (got type: ${type})`, path: `${basePath}/tokens` });
      }
    }
  });

  return errors;
}
