import { ValidationError, ErrorCode, AgentReplayDocument } from './types';

/**
 * 校验跨文档引用完整性 + parent_event_id 循环检测。
 * JSON Schema 无法表达跨文档引用，此函数负责语义层校验。
 * 返回所有错误（非短路），空数组 = 通过。
 */
export function validateReferential(doc: unknown): ValidationError[] {
  const errors: ValidationError[] = [];
  const d = doc as AgentReplayDocument;
  if (!d || typeof d !== 'object') return errors;

  const events = Array.isArray(d.events) ? d.events : [];
  const actions = Array.isArray(d.actions) ? d.actions : [];
  const decisions = Array.isArray(d.decisions) ? d.decisions : [];

  // 构建 id 索引
  const eventIds = new Set<string>();
  const actionIds = new Set<string>();
  const decisionIds = new Set<string>();

  // 1. event id 唯一性
  events.forEach((ev, i) => {
    const id = ev?.id as string | undefined;
    if (typeof id !== 'string') return;
    if (eventIds.has(id)) {
      errors.push({ code: ErrorCode.DUPLICATE_EVENT_ID, message: `Duplicate event id: ${id}`, path: `/events/${i}/id` });
    } else {
      eventIds.add(id);
    }
  });

  actions.forEach(a => { if (typeof a?.id === 'string') actionIds.add(a.id); });
  decisions.forEach(dec => { if (typeof dec?.id === 'string') decisionIds.add(dec.id); });

  // 2. event.action_id / decision_id / parent_event_id 可解析
  events.forEach((ev, i) => {
    const basePath = `/events/${i}`;
    if (typeof ev?.action_id === 'string' && !actionIds.has(ev.action_id)) {
      errors.push({ code: ErrorCode.ORPHAN_ACTION_ID, message: `action_id ${ev.action_id} does not resolve to any action`, path: `${basePath}/action_id` });
    }
    if (typeof ev?.decision_id === 'string' && !decisionIds.has(ev.decision_id)) {
      errors.push({ code: ErrorCode.ORPHAN_DECISION_ID, message: `decision_id ${ev.decision_id} does not resolve to any decision`, path: `${basePath}/decision_id` });
    }
    if (typeof ev?.parent_event_id === 'string' && !eventIds.has(ev.parent_event_id)) {
      errors.push({ code: ErrorCode.ORPHAN_PARENT_EVENT_ID, message: `parent_event_id ${ev.parent_event_id} does not resolve to any event`, path: `${basePath}/parent_event_id` });
    }
  });

  // 3. action.event_ids 可解析 + action.decision_id 可解析
  actions.forEach((a, i) => {
    const basePath = `/actions/${i}`;
    const eventIdsArr = Array.isArray(a?.event_ids) ? a.event_ids : [];
    eventIdsArr.forEach((eid: string, j: number) => {
      if (!eventIds.has(eid)) {
        errors.push({ code: ErrorCode.ORPHAN_EVENT_ID_IN_ACTION, message: `event_id ${eid} in action does not resolve to any event`, path: `${basePath}/event_ids/${j}` });
      }
    });
    if (typeof a?.decision_id === 'string' && !decisionIds.has(a.decision_id)) {
      errors.push({ code: ErrorCode.ORPHAN_DECISION_ID, message: `decision_id ${a.decision_id} on action does not resolve to any decision`, path: `${basePath}/decision_id` });
    }
  });

  // 4. parent_event_id 循环检测
  const parentMap = new Map<string, string | undefined>();
  events.forEach(ev => {
    const id = ev?.id as string | undefined;
    if (typeof id === 'string') {
      parentMap.set(id, typeof ev?.parent_event_id === 'string' ? ev.parent_event_id : undefined);
    }
  });

  for (const startId of parentMap.keys()) {
    const visited = new Set<string>();
    let current: string | undefined = startId;
    while (current && parentMap.has(current)) {
      if (visited.has(current)) {
        // 发现环 —— 仅在回到环的起点时报告一次，避免重复
        if (current === startId) {
          errors.push({ code: ErrorCode.CIRCULAR_PARENT, message: `Circular parent_event_id chain detected starting at ${startId}`, path: `/events` });
        }
        break;
      }
      visited.add(current);
      current = parentMap.get(current);
    }
  }

  return errors;
}
