## Why

当前 AI Agent 编码工具（Claude Code、Codex、Cursor 等）是黑盒——开发过程中 Agent 的思考、决策、工具调用、代码修改几乎不可见。开发者无法回答"Agent 为什么选择这个方案"、"什么时候开始偏离目标"、"Token 消耗在哪里"。要建立 Agent 领域的可观测性标准，第一步是定义统一的、可被所有 adapter 产出、所有 backend 消费的数据契约。没有标准，采集器、存储、回放各自为政，无法形成生态。

## What Changes

- 新增 `agent-replay.json` 数据标准 v0.1.0（semver），定义 Agent 会话的可观测数据格式
- 新增五层聚合模型：Event（原子事件）→ Action（多事件动作）→ Decision（关键决策）→ Session（完整会话）→ Replay（可回放 artifact）
- 定义通用 envelope 字段：`session_id`、`timestamp`、`agent`、`model`、`type`、`action_id`、`decision_id`、`parent_event_id`、`outcome`
- 定义核心事件类型枚举：`read_file`、`edit_file`、`search_code`、`run_test`、`open_browser`、`call_api`、`llm_call`、`decision`，每种核心类型有强类型 payload schema
- 定义扩展事件类型命名空间 `ext:<adapter>:<name>`，支持自由 payload + 可选 `payload_schema_ref`
- 定义 token 数据作为 `llm_call` 事件的字段（input/output/cache_read/cache_write/cost_usd）
- 提供 JSON Schema 机器可读形式（核心类型 payload 可被独立校验）
- 提供一个最小样例 `agent-replay.json`，描述一次完整 Claude Code 会话

## Capabilities

### New Capabilities

- `agent-replay-schema`: `agent-replay.json` 的顶层结构、envelope 字段、schema 版本策略、事件 ID 规则、嵌套树规则
- `replay-event-types`: 核心事件类型枚举、每类的 payload schema、扩展类型命名空间与校验策略
- `replay-aggregation-model`: 五层聚合模型（Event/Action/Decision/Session/Replay）的字段定义与聚合规则，包括 action/decision 的 inline 提示与延迟派生支持

### Modified Capabilities

（无——本项目首次建立 spec，无既有 capability 需修改）

## Impact

- **新增代码/产物**：`schemas/agent-replay.schema.json`（顶层 JSON Schema）、`schemas/events/*.schema.json`（核心事件 payload）、`examples/minimal-session.json`（样例）、`docs/data-standard.md`（人类可读规范）
- **依赖**：无运行时依赖（纯 schema + 文档）；CI 可选引入 JSON Schema 校验器（ajv 等）用于测试
- **后续 change 的契约**：change #2（采集器）必须产出符合本标准的 `agent-replay.json`；change #3（存储）必须消费本标准；change #4（UI）必须按本标准渲染
- **标准化治理**：v0.1 不定义正式治理流程，版本演进用 semver；v1.0 目标才涉及标准化组织形式
