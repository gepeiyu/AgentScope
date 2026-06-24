# Comet Design Handoff

- Change: agent-replay-data-standard
- Phase: design
- Mode: compact
- Context hash: 0b12d36300dcd42f8f93764bfab3a3997b62c710227c1bd3c6cc5da644fdd237

Generated-by: comet-handoff.sh

OpenSpec remains the canonical capability spec. This handoff is a deterministic, source-traceable context pack, not an agent-authored summary.

## openspec/changes/agent-replay-data-standard/proposal.md

- Source: openspec/changes/agent-replay-data-standard/proposal.md
- Lines: 1-33
- SHA256: e04572a3d8b9ba623fc798e3436985dc6565bdec19494c879fff8758ebab8709

```md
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
```

## openspec/changes/agent-replay-data-standard/design.md

- Source: openspec/changes/agent-replay-data-standard/design.md
- Lines: 1-104
- SHA256: 44f2f24b3d1070c1f3de84313d6d6441ccc8740466e26596668930a2dcba2c8c

[TRUNCATED]

```md
## Context

Agent Replay 项目的目标是建立 AI Agent 领域的可观测性标准（"Agent 领域的 OpenTelemetry"）。第一个 change `agent-replay-data-standard` 定义数据契约：`agent-replay.json` 的结构、五层聚合模型、事件类型枚举。

本 change 是纯 schema + 文档产物，不含运行时代码。它的契约被后续 change 消费：
- change #2（采集器）产出符合本标准的文档
- change #3（存储）消费本标准
- change #4（UI）按本标准渲染

当前状态：仓库刚 `git init` + `openspec init`，无任何既有 spec。

## Goals / Non-Goals

**Goals:**
- 定义 v0.1.0 的 `agent-replay.json` 顶层结构、envelope 字段、版本策略
- 定义五层聚合模型（Event/Action/Decision/Session/Replay）的字段与引用完整性规则
- 定义核心事件类型枚举（8 种）及其 payload schema
- 定义扩展类型命名空间 `ext:<adapter>:<name>` 与 freeform payload 策略
- 定义 token 数据作为 `llm_call` 事件的字段
- 提供机器可读的 JSON Schema 文件（可被独立校验）
- 提供一个最小样例文档

**Non-Goals:**
- 任何 adapter 实现（Claude Code 采集器在 change #2）
- 存储实现（change #3）
- UI / Replay Engine（change #4）
- 分析功能：Decision Tree 推导、Failure Analysis（change #5）
- 多 Agent 插件（change #6）
- 正式标准化治理流程（v1.0 目标）
- 跨 session 合并键的存储层实现（仅在本标准中声明由存储层负责）

## Decisions

### Decision 1: semver 版本策略 + 必需特性声明

**选择**：`schema_version` 使用 semver（如 `"0.1.0"`），配合每个版本声明"必需支持的事件类型"列表。

**理由**：v0.x 阶段 schema 快速演化，capability-flags（OTel 风格）的灵活性优势要等生态成熟才显现。semver 对 adapter 作者和消费者都更直观。必需特性声明覆盖了 capability 探测需求，不需要额外的 flags 机制。

**备选**：capability flags `{ features: ["actions", "decisions"] }`。放弃——v0.1 阶段过度设计。

### Decision 2: 事件 ID 会话内唯一，非全局 UUID

**选择**：事件 `id` 在 session 内唯一即可（如 `evt_0001`），不强制 UUID。

**理由**：v0.1 只支持单 session 回放。跨 session 合并由存储层用 `(session.id, event.id)` 复合键处理，不需要在 schema 层强制 UUID。会话内递增 ID 也方便时间线展示。

**备选**：全局 UUID。放弃——人类不可读，v0.1 不需要跨 session 合并。

### Decision 3: 嵌套无界树（parent_event_id）

**选择**：用 `parent_event_id` 表达任意深度的工具调用嵌套树，schema 不限制深度。

**理由**：实际 agent 很少超过 3-4 层嵌套，但 schema 不应人为限制。深度限制应在存储/UI 层做（如 viewer 默认折叠到第 3 层）。`parent_event_id: null` 表示顶层。

**备选**：有界树（max depth 5）+ 超过强制展平。放弃——增加 schema 复杂度，收益低。

### Decision 4: payload 混合校验（核心强 schema + 扩展 freeform）

**选择**：8 个核心事件类型有明确 payload schema（JSON Schema 强校验）；扩展类型 `ext:<adapter>:<name>` 走 freeform，但建议附 `payload_schema_ref` 指向外部 schema。

**理由**：这是 OTel 的做法——核心语义约定强类型保证互操作性，自定义资源放行保证扩展性。纯 freeform 会让标准形同虚设；纯 registry 会限制 adapter 创新。

**备选**：A. 全 freeform（放弃，标准无约束力）；B. 全 registry（放弃，扩展成本高）。

### Decision 5: token 数据作为 llm_call 事件字段，非独立层

**选择**：token 统计（input/output/cache_read/cache_write/cost_usd）作为 `llm_call` 事件的 `tokens` 字段，不作为独立的第六层。

**理由**：token 使用天然绑定于 LLM 调用，而 LLM 调用本身就是 Event。把 token 作为独立层会破坏五层模型的纯行为语义（五层都是关于"做了什么"，token 是"花了多少"）。Token Analysis 功能（change #5）从 `llm_call` 事件聚合即可。

**备选**：新增 `token_usage` 顶层数组。放弃——冗余，且 token 与 llm_call 分离后引用关系复杂。

### Decision 6: Action/Decision 可选 + 支持 inline 提示与延迟派生

**选择**：`actions` 和 `decisions` 数组可选（可为空或省略）。事件可带 `action_id`/`decision_id` 提示。adapter 可 inline 发射 `decision` 事件，也可留给分析层（change #5）延迟派生。

**理由**：不同 adapter 能力不同——Claude Code 有 Plan 工具可 inline 发射决策，其他 agent 可能只能事后推导。标准不应强制某一种方式。存储层（change #3）负责最终聚合。

**备选**：强制 adapter 发射 actions/decisions。放弃——抬高 adapter 实现门槛，阻碍生态。
```

Full source: openspec/changes/agent-replay-data-standard/design.md

## openspec/changes/agent-replay-data-standard/tasks.md

- Source: openspec/changes/agent-replay-data-standard/tasks.md
- Lines: 1-57
- SHA256: b4430620b2d34f8e15e2b2d364f36ac5e39b2a39f17cdc879d31113568f1c04c

```md
## 1. 顶层 JSON Schema

- [ ] 1.1 创建 `schemas/agent-replay.schema.json`，定义顶层结构（schema_version、session、events、actions、decisions）与字段类型
- [ ] 1.2 在 schema 中声明 `schema_version` 为 semver 格式（regex 校验）
- [ ] 1.3 定义 `session` 对象 schema（id、agent、agent_version、model、started_at、ended_at、goal）
- [ ] 1.4 定义 event envelope schema（id、timestamp、type、outcome、action_id、decision_id、parent_event_id、tokens、payload）

## 2. 核心事件类型 payload schema

- [ ] 2.1 创建 `schemas/events/read_file.schema.json`（path 必需、bytes 可选）
- [ ] 2.2 创建 `schemas/events/edit_file.schema.json`（path、diff 必需；bytes_added、bytes_removed 可选）
- [ ] 2.3 创建 `schemas/events/search_code.schema.json`（query 必需；scope、match_count 可选）
- [ ] 2.4 创建 `schemas/events/run_test.schema.json`（command、exit_code 必需；duration_ms 可选）
- [ ] 2.5 创建 `schemas/events/open_browser.schema.json`（url 必需；purpose 可选）
- [ ] 2.6 创建 `schemas/events/call_api.schema.json`（endpoint、method 必需；status_code、duration_ms 可选）
- [ ] 2.7 创建 `schemas/events/llm_call.schema.json`（messages_count 可选；envelope.tokens 字段在此通过 $ref 强制必需）
- [ ] 2.8 创建 `schemas/events/decision.schema.json`（chosen 必需；rejected、rationale 可选）
- [ ] 2.9 在顶层 schema 中用 oneOf/$ref 将核心 type 与对应 payload schema 绑定

## 3. 扩展类型与 token 约束

- [ ] 3.1 在 schema 中定义 `ext:<adapter>:<name>` 类型格式（regex 校验，三段式）
- [ ] 3.2 扩展类型 payload 声明为 freeform（additionalProperties: true），可选 `payload_schema_ref` 字符串字段
- [ ] 3.3 强制 `tokens` 字段仅出现在 `llm_call` 事件上（非 llm_call 事件出现 tokens 时校验失败）
- [ ] 3.4 定义 `tokens` 对象 schema（input、output 必需；cache_read、cache_write、cost_usd 可选）

## 4. 聚合模型 schema

- [ ] 4.1 定义 `actions` 数组 schema（id、type、event_ids、decision_id）
- [ ] 4.2 定义 `decisions` 数组 schema（id、chosen、rejected、rationale、timestamp）
- [ ] 4.3 添加引用完整性校验：action.event_ids 引用必须存在于 events；action_id/decision_id/parent_event_id 引用必须可解析
- [ ] 4.4 添加 parent_event_id 循环引用检测说明（JSON Schema 无法表达，记录为校验器责任，在 docs 中说明）

## 5. 样例文档

- [ ] 5.1 创建 `examples/minimal-session.json`：一个 session + 单个 read_file 事件
- [ ] 5.2 创建 `examples/claude-code-session.json`：完整 Claude Code 会话样例，含 read_file、edit_file、search_code、run_test、llm_call（带 tokens）、一个 decision 事件、一个嵌套工具调用（parent_event_id）、一个 action 聚合
- [ ] 5.3 创建 `examples/extension-event.json`：包含一个 `ext:claude-code:plan-tool` 扩展类型事件，验证 freeform payload 接受

## 6. 人类可读文档

- [ ] 6.1 创建 `docs/data-standard.md`：五层模型概述、envelope 字段表、核心类型枚举表、扩展类型说明
- [ ] 6.2 在文档中记录四个已决设计决策（semver、会话内 ID、无界嵌套、混合 payload 校验）及理由
- [ ] 6.3 在文档中记录三个 open questions（治理流程、必需特性分级、payload_schema_ref 格式）

## 7. 校验与测试

- [ ] 7.1 添加 `package.json` 的 ajv（或等效 JSON Schema 校验器）devDependency
- [ ] 7.2 创建 `test/validate-examples.test.js`：用顶层 schema 校验三个样例文档，全部通过
- [ ] 7.3 创建 `test/negative-cases.test.js`：校验故意违规的文档（重复 event id、孤儿 action_id、llm_call 缺 tokens、非 llm_call 带 tokens、malformed ext type）全部失败
- [ ] 7.4 运行 `npm test` 确认全部通过

## 8. README 与收尾

- [ ] 8.1 创建仓库根 `README.md`：项目简介（Agent Replay = OpenTelemetry for AI Agents）、当前 change 状态、如何运行校验
- [ ] 8.2 确认 `openspec validate agent-replay-data-standard` 通过
- [ ] 8.3 git commit：`feat(data-standard): define agent-replay.json v0.1.0 schema and five-layer model`
```

## openspec/changes/agent-replay-data-standard/specs/agent-replay-schema/spec.md

- Source: openspec/changes/agent-replay-data-standard/specs/agent-replay-schema/spec.md
- Lines: 1-97
- SHA256: 50dfeae1a2bf1d5dc5a64fcd72df797d710ff0d078734438adda6e380f1d8672

[TRUNCATED]

```md
## ADDED Requirements

### Requirement: Top-level replay document structure

An `agent-replay.json` document SHALL be a JSON object with the following top-level fields:
- `schema_version` (string, semver, required) — the data standard version this document conforms to
- `session` (object, required) — session metadata per the session-metadata requirement
- `events` (array of event objects, required, minimum 1) — atomic events in chronological order
- `actions` (array of action objects, optional) — aggregation units; MAY be empty or omitted when derivation is deferred
- `decisions` (array of decision objects, optional) — key decision points; MAY be empty or omitted

#### Scenario: Minimal valid document
- **WHEN** a document contains only `schema_version`, `session`, and `events`
- **THEN** the document SHALL be valid against the top-level schema
- **AND** `actions` and `decisions` SHALL be treated as empty arrays

#### Scenario: Document with aggregations
- **WHEN** a document includes `actions` and `decisions` arrays
- **THEN** each action's `event_ids` SHALL reference event IDs that exist in `events`
- **AND** each decision's `id` referenced by events' `decision_id` SHALL exist in `decisions`

### Requirement: Session metadata

The `session` object SHALL contain:
- `id` (string, required) — session-unique identifier; event IDs are scoped to this session
- `agent` (string, required) — adapter identifier from the adapter registry (e.g., `claude-code`)
- `agent_version` (string, required) — version of the adapter that produced the session
- `model` (string, required) — model identifier used for the primary LLM (e.g., `claude-opus-4-7`)
- `started_at` (ISO 8601 timestamp, required) — session start time
- `ended_at` (ISO 8601 timestamp, optional) — session end time; omitted if session is ongoing
- `goal` (string, optional) — free-text description of the session's objective

#### Scenario: Completed session
- **WHEN** a session has finished
- **THEN** both `started_at` and `ended_at` SHALL be present
- **AND** `ended_at` SHALL be greater than or equal to `started_at`

#### Scenario: In-progress session
- **WHEN** a session is still running when the document is emitted
- **THEN** `ended_at` SHALL be omitted
- **AND** the document SHALL still be valid

### Requirement: Event envelope fields

Every event object SHALL contain the following envelope fields:
- `id` (string, required) — session-unique event identifier
- `timestamp` (ISO 8601, required) — when the event occurred
- `type` (string, required) — event type; either a core enum value or an `ext:<adapter>:<name>` extension
- `outcome` (enum: `success` | `failure` | `cancelled`, required) — result of the event

Every event object MAY contain:
- `action_id` (string, optional) — hints which action this event belongs to; the action MUST exist in `actions` if present
- `decision_id` (string, optional) — hints which decision this event is part of; the decision MUST exist in `decisions` if present
- `parent_event_id` (string, optional) — parent event for nested tool calls; forms an unbounded tree; the referenced event MUST exist in `events`
- `tokens` (object, optional) — token accounting, present only on `llm_call` events per the token-accounting requirement

#### Scenario: Top-level event
- **WHEN** an event is a top-level action by the agent
- **THEN** `parent_event_id` SHALL be omitted or null
- **AND** `action_id` and `decision_id` MAY be omitted

#### Scenario: Nested tool call
- **WHEN** an agent tool spawns a sub-agent or nested tool
- **THEN** the nested event SHALL set `parent_event_id` to the parent event's `id`
- **AND** nesting depth SHALL NOT be bounded by the schema

### Requirement: Schema versioning

The data standard SHALL use semantic versioning (semver) for `schema_version`.
- v0.x versions MAY introduce breaking changes between minor versions
- v1.0+ SHALL follow semver compatibility rules

The standard SHALL ship a machine-readable JSON Schema file per version, located at `schemas/agent-replay.schema.json`, that validates the top-level document structure and core event payloads.

#### Scenario: Unknown schema version
- **WHEN** a consumer receives a document with `schema_version` it does not recognize
- **THEN** the consumer SHALL reject the document with a clear version-mismatch error
- **AND** SHALL NOT attempt to parse events

#### Scenario: Machine-readable schema available
```

Full source: openspec/changes/agent-replay-data-standard/specs/agent-replay-schema/spec.md

## openspec/changes/agent-replay-data-standard/specs/replay-aggregation-model/spec.md

- Source: openspec/changes/agent-replay-data-standard/specs/replay-aggregation-model/spec.md
- Lines: 1-95
- SHA256: 838f4f2a7f823e72f938d8e10d63c96de70742977d741ff6e96b7e8cf315a3a4

[TRUNCATED]

```md
## ADDED Requirements

### Requirement: Five-layer aggregation model

The standard SHALL define five aggregation layers, from atomic to replayable:
1. **Event** — atomic unit; the only required layer; carried in the `events` array
2. **Action** — a group of events forming a logical action (e.g., "debug"); carried in `actions`; optional
3. **Decision** — a key branching point where the agent chose one path over others; carried in `decisions`; optional
4. **Session** — one complete work session; represented by the `session` object; exactly one per document
5. **Replay** — the document itself; a replayable artifact of one session

#### Scenario: Layers present
- **WHEN** a document contains `session`, `events`, `actions`, and `decisions`
- **THEN** all five layers SHALL be represented
- **AND** each layer SHALL reference the layer below it (actions reference events; decisions reference actions or events)

#### Scenario: Events-only document
- **WHEN** a document contains only `session` and `events`
- **THEN** the Event, Session, and Replay layers SHALL be present
- **AND** the Action and Decision layers SHALL be considered empty (derivable later)

### Requirement: Action aggregation structure

An action object SHALL contain:
- `id` (string, required) — session-unique action identifier
- `type` (string, required) — action category (e.g., `debug`, `implement`, `refactor`, `test`); freeform but SHOULD use lowercase kebab-case
- `event_ids` (array of strings, required, minimum 1) — ordered list of event IDs belonging to this action
- `decision_id` (string, optional) — the decision this action implements, if any

Events MAY carry an `action_id` hint pointing to an action. When an action exists, every event with that `action_id` SHALL be listed in the action's `event_ids`.

#### Scenario: Action with hinted events
- **WHEN** events carry `action_id: "act_02"` and an action with `id: "act_02"` exists
- **THEN** all such events SHALL appear in the action's `event_ids` array
- **AND** the order of `event_ids` SHALL match the events' chronological order

#### Scenario: Orphan action_id hint
- **WHEN** an event carries `action_id: "act_99"` but no action with that id exists
- **THEN** the document SHALL be invalid
- **AND** validation SHALL fail with an unresolved-action-reference error

### Requirement: Decision aggregation structure

A decision object SHALL contain:
- `id` (string, required) — session-unique decision identifier
- `chosen` (string, required) — the option or path selected
- `rejected` (array of strings, optional) — options considered but not chosen
- `rationale` (string, optional) — free-text reasoning
- `timestamp` (ISO 8601, optional) — when the decision was made

Decisions MAY be emitted inline (via a `decision` event or by setting `decision_id` on events) or derived retrospectively by analysis layers. The standard SHALL NOT mandate which approach an adapter uses.

#### Scenario: Inline decision via decision event
- **WHEN** an adapter emits an event of type `decision` with payload `{ chosen: "redis", rejected: ["postgres"] }`
- **THEN** a corresponding entry SHALL exist in the `decisions` array
- **AND** the decision's `id` MAY be referenced by other events' `decision_id`

#### Scenario: Retrospective decision derivation
- **WHEN** no `decision` events were emitted but an analysis layer derives a decision post-hoc
- **THEN** the derived decision SHALL be added to the `decisions` array
- **AND** events the decision covers SHALL have their `decision_id` populated

### Requirement: Aggregation reference integrity

The standard SHALL require referential integrity across aggregation layers:
- Every `action_id` on an event MUST resolve to an action in `actions`
- Every `decision_id` on an event or action MUST resolve to a decision in `decisions`
- Every `parent_event_id` on an event MUST resolve to another event in `events`
- Every `event_id` in an action's `event_ids` MUST resolve to an event in `events`
- No circular references SHALL exist in `parent_event_id` chains

#### Scenario: Valid references
- **WHEN** all cross-layer references resolve to existing objects
- **THEN** the document SHALL be valid

#### Scenario: Circular parent chain
- **WHEN** event A's `parent_event_id` points to B, and B's points to A
- **THEN** the document SHALL be invalid
- **AND** validation SHALL fail with a circular-reference error

```

Full source: openspec/changes/agent-replay-data-standard/specs/replay-aggregation-model/spec.md

## openspec/changes/agent-replay-data-standard/specs/replay-event-types/spec.md

- Source: openspec/changes/agent-replay-data-standard/specs/replay-event-types/spec.md
- Lines: 1-86
- SHA256: 06afff4b8296f02be787f13b74a23c55cf167f7d60a2983ee8f264a400fa6830

[TRUNCATED]

```md
## ADDED Requirements

### Requirement: Core event type enumeration

The standard SHALL define the following core event types. Every adapter MUST be able to emit these types when the underlying agent performs the corresponding action:
- `read_file` — agent reads a file
- `edit_file` — agent modifies a file
- `search_code` — agent searches code or files
- `run_test` — agent runs a test command
- `open_browser` — agent opens a browser or URL
- `call_api` — agent calls an external API
- `llm_call` — agent invokes the LLM (carries token accounting)
- `decision` — agent records a key decision point

#### Scenario: Core type recognized
- **WHEN** an event has `type` set to one of the core enum values
- **THEN** the event payload SHALL be validated against the corresponding core payload schema
- **AND** no `payload_schema_ref` field SHALL be required

#### Scenario: Unknown core type
- **WHEN** an event has `type` set to a value that is neither a core enum nor an `ext:` extension
- **THEN** the document SHALL be invalid
- **AND** validation SHALL fail with an unknown-type error

### Requirement: Core payload schemas

Each core event type SHALL have a defined payload schema:
- `read_file`: `{ path: string (required), bytes: integer (optional) }`
- `edit_file`: `{ path: string (required), diff: string (required), bytes_added: integer (optional), bytes_removed: integer (optional) }`
- `search_code`: `{ query: string (required), scope: string (optional), match_count: integer (optional) }`
- `run_test`: `{ command: string (required), exit_code: integer (required), duration_ms: integer (optional) }`
- `open_browser`: `{ url: string (required), purpose: string (optional) }`
- `call_api`: `{ endpoint: string (required), method: string (required), status_code: integer (optional), duration_ms: integer (optional) }`
- `llm_call`: `{ messages_count: integer (optional) }` — token data rides in the envelope `tokens` field
- `decision`: `{ chosen: string (required), rejected: array of strings (optional), rationale: string (optional) }`

#### Scenario: read_file payload validation
- **WHEN** an event of type `read_file` has a payload missing the `path` field
- **THEN** validation SHALL fail with a missing-required-field error naming `path`

#### Scenario: edit_file payload with diff
- **WHEN** an event of type `edit_file` has `path` and `diff` fields
- **THEN** the event SHALL be valid
- **AND** `bytes_added` and `bytes_removed` MAY be omitted

### Requirement: Extension event types

Adapters MAY emit events for agent-specific actions not covered by core types using the extension namespace. An extension type SHALL have the form `ext:<adapter>:<name>` where `<adapter>` matches the session's `agent` field and `<name>` is a lowercase kebab-case identifier.

Extension event payloads SHALL be freeform (no schema enforcement by the core standard). An extension event MAY include a `payload_schema_ref` field (string) pointing to an external schema URI or path for consumers that wish to validate.

#### Scenario: Extension type accepted
- **WHEN** an event has `type` `ext:claude-code:plan-tool`
- **THEN** the event SHALL be accepted as valid
- **AND** the payload SHALL NOT be validated against any core schema
- **AND** `payload_schema_ref` MAY be present or absent

#### Scenario: Malformed extension type
- **WHEN** an event has `type` `ext:claude-code` (missing name segment)
- **THEN** the document SHALL be invalid
- **AND** validation SHALL fail with a malformed-extension-type error

### Requirement: Token accounting on llm_call events

The `tokens` field SHALL be present on every `llm_call` event and SHALL contain:
- `input` (integer, required) — input tokens consumed
- `output` (integer, required) — output tokens generated
- `cache_read` (integer, optional) — tokens served from cache
- `cache_write` (integer, optional) — tokens written to cache
- `cost_usd` (number, optional) — estimated cost in USD

The `tokens` field SHALL NOT be present on non-`llm_call` core events.

#### Scenario: llm_call with full token data
- **WHEN** an `llm_call` event includes `tokens` with `input`, `output`, `cache_read`, `cache_write`, and `cost_usd`
- **THEN** the event SHALL be valid

#### Scenario: llm_call missing tokens
- **WHEN** an `llm_call` event omits the `tokens` field
- **THEN** the document SHALL be invalid
```

Full source: openspec/changes/agent-replay-data-standard/specs/replay-event-types/spec.md

