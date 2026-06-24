# Agent Replay 数据标准 v0.1.0

> 本文档是人类可读规范。机器可读的权威来源是 `schemas/agent-replay.schema.json` 及 `schemas/events/*.schema.json`。两者必须一致，CI 用 schema 校验样例文档。

## 概述

`agent-replay.json` 是 AI Agent 会话的可观测数据格式，目标是成为 Agent 领域的 OpenTelemetry。一个文档 = 一个 Replay = 一次可回放的会话。

## 五层聚合模型

从原子到可回放，共五层：

| 层 | 载体 | 必需 | 说明 |
|----|------|------|------|
| Event | `events[]` | 是 | 原子事件，唯一必需层 |
| Action | `actions[]` | 否 | 一组事件构成的逻辑动作（如 debug） |
| Decision | `decisions[]` | 否 | 关键决策点（选 A 弃 B） |
| Session | `session` 对象 | 是 | 一次完整会话，每文档恰好一个 |
| Replay | 文档本身 | 是 | 可回放 artifact |

Action 与 Decision 可选——adapter 可 inline 发射（如 Claude Code 的 Plan 工具），也可留给分析层延迟派生。Event 可带 `action_id`/`decision_id` 提示归属。

## 顶层字段

| 字段 | 类型 | 必需 | 说明 |
|------|------|------|------|
| `schema_version` | string (semver) | 是 | 数据标准版本，如 `"0.1.0"` |
| `session` | object | 是 | 会话元数据 |
| `events` | array (min 1) | 是 | 原子事件，按时间顺序 |
| `actions` | array | 否 | 动作聚合，可为空或省略 |
| `decisions` | array | 否 | 决策聚合，可为空或省略 |

## Session 字段

| 字段 | 类型 | 必需 | 说明 |
|------|------|------|------|
| `id` | string | 是 | 会话唯一标识 |
| `agent` | string | 是 | adapter 标识（如 `claude-code`） |
| `agent_version` | string | 是 | adapter 版本 |
| `model` | string | 是 | 主 LLM 模型标识 |
| `started_at` | ISO 8601 | 是 | 会话开始时间 |
| `ended_at` | ISO 8601 | 否 | 会话结束时间；进行中省略 |
| `goal` | string | 否 | 会话目标描述 |

## Event envelope 字段

所有事件共享 envelope：

| 字段 | 类型 | 必需 | 说明 |
|------|------|------|------|
| `id` | string | 是 | 会话内唯一事件标识 |
| `timestamp` | ISO 8601 | 是 | 事件发生时间 |
| `type` | string | 是 | 核心枚举或 `ext:<adapter>:<name>` |
| `outcome` | enum | 是 | `success` / `failure` / `cancelled` |
| `payload` | object | 是（核心）/ 否（扩展） | 事件特异数据 |
| `action_id` | string | 否 | 归属动作；须可解析到 `actions[]` |
| `decision_id` | string | 否 | 归属决策；须可解析到 `decisions[]` |
| `parent_event_id` | string | 否 | 父事件（嵌套工具调用）；须可解析且无环 |
| `tokens` | object | 否 | token 统计；**仅 `llm_call` 事件可携带** |

## 核心事件类型

| type | payload 必需字段 | payload 可选字段 |
|------|------------------|------------------|
| `read_file` | `path` | `bytes` |
| `edit_file` | `path`, `diff` | `bytes_added`, `bytes_removed` |
| `search_code` | `query` | `scope`, `match_count` |
| `run_test` | `command`, `exit_code` | `duration_ms` |
| `open_browser` | `url` | `purpose` |
| `call_api` | `endpoint`, `method` | `status_code`, `duration_ms` |
| `llm_call` | （无） | `messages_count`；token 数据在 envelope `tokens` 字段 |
| `decision` | `chosen` | `rejected[]`, `rationale` |

## 扩展事件类型

adapter 可用 `ext:<adapter>:<name>` 命名空间发射 agent 专属事件：

- 格式：`^ext:[a-z0-9-]+:[a-z0-9-]+$`（三段式，小写 kebab-case）
- `<adapter>` 应匹配 `session.agent`
- payload 为 freeform（核心标准不校验）
- 可附 `payload_schema_ref`（字符串）指向外部 schema URI，供消费者可选校验

## Token 统计

`tokens` 对象（仅 `llm_call` 事件）：

| 字段 | 类型 | 必需 | 说明 |
|------|------|------|------|
| `input` | integer | 是 | 输入 token |
| `output` | integer | 是 | 输出 token |
| `cache_read` | integer | 否 | 缓存命中 token |
| `cache_write` | integer | 否 | 缓存写入 token |
| `cost_usd` | number | 否 | 估算成本（美元） |

非 `llm_call` 事件携带 `tokens` 视为无效。

## 引用完整性

跨层引用必须可解析：

- `event.action_id` → `actions[].id`
- `event.decision_id` → `decisions[].id`
- `event.parent_event_id` → `events[].id`（且无环）
- `action.event_ids[]` → `events[].id`
- `action.decision_id` → `decisions[].id`

事件 `id` 在 session 内必须唯一。跨 session 合并由存储层用 `(session.id, event.id)` 复合键处理。

## 校验三层架构

文档有效 = 三层校验全部通过：

1. **结构校验**（JSON Schema / ajv）：字段类型、required、oneOf type 分支、payload $ref、semver 格式
2. **引用完整性**（`validateReferential`）：跨文档 ID 解析、parent 链无环、event id 唯一
3. **tokens 放置**（`validateTokensPlacement`）：仅 llm_call 可携带 tokens

三层全部执行（非短路），返回所有错误。JSON Schema 无法表达跨文档引用与 type 依赖约束，故拆分。

## 已决设计决策

1. **semver 版本策略**：`schema_version` 用 semver，v0.x 允许 breaking change，v1.0+ 遵循兼容性规则。备选 capability flags 放弃——v0.1 过度设计。
2. **会话内 ID**：事件 `id` 会话内唯一即可，不强制 UUID。跨 session 合并由存储层复合键处理。
3. **无界嵌套树**：`parent_event_id` 允许任意深度，schema 不限制。UI 层自行折叠。
4. **混合 payload 校验**：8 核心类型强 schema；扩展类型 freeform + 可选 `payload_schema_ref`。OTel 同此做法。

## Open Questions（v0.1 不决，记录给未来）

- **正式标准化治理流程**：v1.0 才定义（谁有权改核心枚举？如何提案？）
- **核心类型必需 vs 可选分级**：v0.1 假设所有核心类型在 adapter 能力范围内必须支持；v0.2 可引入 `REQUIRED_FEATURES` 声明
- **`payload_schema_ref` 标准格式**：URI？相对路径？版本化？v0.1 仅建议字段存在，不规定格式
