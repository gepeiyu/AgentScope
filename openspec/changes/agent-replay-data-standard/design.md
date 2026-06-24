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

### Decision 7: 机器可读 JSON Schema 与人类可读文档并行

**选择**：同时提供 `schemas/agent-replay.schema.json`（机器可读，含核心 payload $ref）和 `docs/data-standard.md`（人类可读规范）。

**理由**：JSON Schema 是消费者校验的权威来源；人类文档帮助 adapter 作者理解。两者必须一致，CI 应校验样例文档通过 JSON Schema。

## Risks / Trade-offs

- **[Risk] 核心 payload schema 过于固定，未来 agent 行为无法表达** → Mitigation: `ext:*` 扩展类型 + freeform payload 提供逃生通道；核心类型仅在 v1.0 后冻结，v0.x 允许 breaking change
- **[Risk] 五层模型过度设计，实际 adapter 只能填 Event** → Mitigation: Action/Decision 可选；inline 提示与延迟派生都支持；MVP 验收只要求 Event + Session
- **[Risk] JSON Schema 与人类文档漂移** → Mitigation: CI 用 JSON Schema 校验样例文档；样例文档是两者一致的活证据
- **[Trade-off] 会话内 ID 简化了 v0.1，但跨 session 合并需要存储层加复合键** → 接受：跨 session 是 v0.3+ 需求，存储层本就需要 session_id 列
- **[Trade-off] 无界嵌套树允许任意深度，但 UI 渲染需自行限制** → 接受：UI 层默认折叠，schema 不背 UI 限制的锅

## Migration Plan

无迁移——这是首个 change，无既有数据。未来 v0.1 → v0.2 的 breaking change 由 `schema_version` 字段守护：消费者拒绝未知版本。

## Open Questions

- **正式标准化治理流程**：v1.0 才定义（谁有权改核心枚举？如何提案？）——记录为未来 change
- **核心事件类型是否需要"必需 vs 可选"分级**：v0.1 假设所有核心类型都"adapter 能力范围内必须支持"，但某些 agent 可能无 browser 操作。v0.2 可引入 `REQUIRED_FEATURES` 声明
- **`payload_schema_ref` 的标准格式**：URI？相对路径？版本化？v0.1 仅建议字段存在，不规定格式
