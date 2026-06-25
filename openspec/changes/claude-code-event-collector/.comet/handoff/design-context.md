# Comet Design Handoff

- Change: claude-code-event-collector
- Phase: design
- Mode: compact
- Context hash: a4d4ebd186aad48959f4dbc002f074c7d7d89bb105f5b2104899e4393b223ffb

Generated-by: comet-handoff.sh

OpenSpec remains the canonical capability spec. This handoff is a deterministic, source-traceable context pack, not an agent-authored summary.

## openspec/changes/claude-code-event-collector/proposal.md

- Source: openspec/changes/claude-code-event-collector/proposal.md
- Lines: 1-35
- SHA256: ffc10c596d5ec95bf290acaa189bf43b7faf97545a53603003e43ea151aba428

```md
## Why

`agent-replay-data-standard` 定义了 `agent-replay.json` 数据契约，但还没有任何 adapter 能产出符合该契约的文档。Claude Code 是 v0.1 路线图的首要支持目标（PRD v0.1: "Claude Code 支持 + Replay Viewer"）。没有采集器，存储和 UI 都无数据可消费。本 change 实现第一个 adapter，验证数据标准的可行性，并为后续 change 提供真实数据源。

## What Changes

- 新增 Claude Code Hook 适配层：注册 PreToolUse/PostToolUse 等 hook，捕获工具调用事件
- 新增 Transcript 解析器：从 Claude Code transcript 文件提取对话与决策线索
- 新增事件归一化器：将 Claude Code 原始事件映射到 `agent-replay.json` v0.1.0 核心类型（read_file/edit_file/search_code/run_test/llm_call/decision）
- 新增 session 元数据生成：从 Claude Code 环境提取 agent_version、model、started_at/ended_at、goal
- 新增 token 采集：从 LLM 响应提取 input/output/cache token 与 cost
- 新增嵌套工具调用追踪：通过 parent_event_id 表达 sub-agent / 嵌套 tool 调用树
- 新增 `agent-replay.json` 文档输出器：按 v0.1.0 schema 组装完整文档并通过校验
- 新增扩展事件类型 `ext:claude-code:plan-tool` 等 Claude Code 特有行为的表达

## Capabilities

### New Capabilities

- `claude-code-hook-adapter`: Claude Code Hook 事件采集，将 PreToolUse/PostToolUse 等 hook 回调转换为标准化事件流
- `claude-code-transcript-parser`: 解析 Claude Code transcript 文件，提取对话历史与决策线索
- `replay-event-normalizer`: 将 Claude Code 原始事件映射到 agent-replay.json v0.1.0 核心类型枚举与 envelope 字段
- `replay-document-emitter`: 组装并输出符合 schema 的 agent-replay.json 文档，含 session 元数据、事件、token、嵌套关系

### Modified Capabilities

（无——本 change 消费 `agent-replay-data-standard` 定义的契约，不修改其 spec）

## Impact

- **新增代码**：`src/adapters/claude-code/` 目录（hook-adapter.ts、transcript-parser.ts、normalizer.ts、emitter.ts、index.ts）
- **依赖**：依赖 `agent-replay-data-standard` 的 JSON Schema 文件用于输出校验；依赖 Claude Code Hook API（需调研具体接口）
- **配置**：Claude Code settings.json 注册 hook 指向本 adapter
- **后续 change 契约**：输出是 `replay-storage-sqlite`（#3）的输入；输出格式必须通过 `agent-replay-data-standard`（#1）的 schema 校验
- **风险**：Claude Code Hook API 可能未公开稳定接口；Transcript 格式可能版本间变化；decision 事件的采集可能需要启发式
```

## openspec/changes/claude-code-event-collector/design.md

- Source: openspec/changes/claude-code-event-collector/design.md
- Lines: 1-94
- SHA256: 7ef91649ccabd5863cc3c85b95bda86779c2233da728dfd566c5de251546ab70

[TRUNCATED]

```md
## Context

`agent-replay-data-standard`（#1）定义了 `agent-replay.json` v0.1.0 契约。本 change 实现第一个 adapter，从 Claude Code 采集事件并产出符合该契约的文档。Claude Code 提供两类数据源：Hook 系统（实时工具调用回调）和 Transcript 文件（会话历史记录）。

当前状态：#1 的 schema 尚未实现（仅 spec + design），本 change 的输出校验依赖 #1 落地 JSON Schema 文件。实现顺序上 #1 应先进入 build。

## Goals / Non-Goals

**Goals:**
- 实现 Claude Code Hook 适配，捕获工具调用事件（Read/Edit/Bash/Glob/Grep 等）
- 实现 Transcript 解析，提取对话历史与 LLM 调用 token 数据
- 实现事件归一化，映射到 8 种核心类型 + Claude Code 扩展类型
- 实现 session 元数据生成（agent、model、时间戳、goal）
- 实现嵌套工具调用追踪（sub-agent、Task 工具的 parent_event_id）
- 输出通过 `agent-replay.json` v0.1.0 schema 校验的完整文档

**Non-Goals:**
- 存储实现（#3）
- UI 渲染（#4）
- 其他 Agent 适配（#6）
- Decision Tree 自动推导（#5）——本 change 仅 inline 发射能识别的 decision 事件
- Hook API 的稳定性保证（受 Claude Code 版本影响）

## Decisions

### Decision 1: 双数据源策略（Hook 为主，Transcript 为辅）

**选择**：Hook 系统作为主要实时事件源（PreToolUse/PostToolUse 捕获工具调用）；Transcript 作为补充源（提取 LLM token 数据、对话历史、goal）。

**理由**：Hook 提供精确的工具调用时机与参数，但可能不暴露 LLM 内部 token 统计；Transcript 包含完整对话但时序精度较低。两者互补。最终文档由 Hook 事件流为主干，Transcript 数据 enrichment。

**备选**：A. 仅 Hook（放弃，token 数据可能缺失）；B. 仅 Transcript（放弃，工具调用时序不精确）。

### Decision 2: 技术栈 TypeScript + Node.js

**选择**：使用 TypeScript 实现 adapter，通过 npx/tsx 运行，与 Claude Code 的 Node 生态一致。

**理由**：Claude Code 本身基于 Node；Hook 回调可直接调用 Node 脚本；TypeScript 提供类型安全，便于对接 JSON Schema。

**备选**：Python（放弃，与 Claude Code 生态不一致，Hook 调用需额外进程）。

### Decision 3: 事件 ID 用 Hook 回调顺序 + 前缀

**选择**：事件 ID 形如 `evt_<sequential_counter>`（如 `evt_0001`），由 adapter 在收到 Hook 事件时递增分配。Transcript 补充的事件按时间戳插入并继续递增。

**理由**：会话内唯一即可（#1 决策），顺序递增 ID 便于时间线展示与 parent_event_id 引用。

### Decision 4: 工具名到核心类型的映射表

**选择**：维护一张静态映射表，将 Claude Code 工具名映射到核心事件类型：
- Read → read_file
- Edit/Write → edit_file
- Glob/Grep → search_code
- Bash（含 test 命令）→ run_test（启发式检测）或 call_api
- WebFetch/WebSearch → open_browser
- Task（sub-agent）→ 触发嵌套事件树，parent_event_id 指向父事件
- Plan → ext:claude-code:plan-tool（扩展类型，因无对应核心类型）

**理由**：静态映射简单可测；启发式部分（Bash 判断是否 test）明确标注，便于后续优化。

**备选**：ML 分类器（放弃，v0.1 过度设计）。

### Decision 5: decision 事件的保守采集策略

**选择**：仅当 Claude Code 显式使用 Plan 工具或输出明确决策文本时发射 `decision` 事件；其余决策留给 #5 分析层延迟派生。

**理由**：保守采集避免误报；Plan 工具是 Claude Code 显式决策点，可靠。文本启发式误报率高，v0.1 不做。

### Decision 6: 实时累积 + 会话结束落盘

**选择**：adapter 在内存中累积事件，会话结束（Stop hook 或 Transcript 关闭）时一次性输出完整 `agent-replay.json` 文档。

**理由**：单文档输出便于校验与消费；实时流式输出 v0.1 不需要。内存累积对单会话事件量（通常 <10K 事件）无压力。

**备选**：流式追加写入（放弃，JSON 文档需完整结构，流式需 NDJSON 变体，v0.1 不引入）。

## Risks / Trade-offs

- **[Risk] Claude Code Hook API 未公开稳定** → Mitigation: adapter 抽象 Hook 接口，版本变化时仅改适配层；在 design doc 记录依赖的 Hook 事件清单
- **[Risk] Transcript 格式版本间变化** → Mitigation: parser 容错，未知字段忽略而非崩溃；CI 用多版本 transcript 样例测试
```

Full source: openspec/changes/claude-code-event-collector/design.md

## openspec/changes/claude-code-event-collector/tasks.md

- Source: openspec/changes/claude-code-event-collector/tasks.md
- Lines: 1-59
- SHA256: 75b8d8f7294e2e43e678c20645a49c2866343d99c28eb3957deedfa24abce873

```md
## 1. 项目脚手架

- [ ] 1.1 创建 `src/adapters/claude-code/` 目录结构与 tsconfig
- [ ] 1.2 添加依赖：ajv（schema 校验）、typescript、tsx（运行时）
- [ ] 1.3 配置 `package.json` 脚本：build、dev、test

## 2. Hook Adapter 实现

- [ ] 2.1 实现 hook 入口脚本 `src/adapters/claude-code/hook-entry.ts`：从 stdin 读取 JSON，分发到对应处理器
- [ ] 2.2 实现 SessionStart 处理：初始化 session accumulator（started_at、agent、agent_version）
- [ ] 2.3 实现 PreToolUse 处理：记录工具调用开始，分配 event ID，暂存 pending 事件
- [ ] 2.4 实现 PostToolUse 处理：配对 PreToolUse，设置 outcome，推送完成事件
- [ ] 2.5 实现 Stop 处理：设置 ended_at，触发 emitter 落盘
- [ ] 2.6 实现嵌套追踪：Task 工具调用时记录 parent_event_id 上下文

## 3. Transcript Parser 实现

- [ ] 3.1 调研 Claude Code transcript 文件路径定位机制（spike，记录发现到 design open questions）
- [ ] 3.2 实现 transcript 文件发现与读取（容错：缺失时警告并继续）
- [ ] 3.3 实现 LLM 调用条目解析：提取 input/output/cache token 与 cost
- [ ] 3.4 实现 goal 提取：从首条 user message 提取，截断至 500 字符
- [ ] 3.5 实现未知字段容错：跳过而非崩溃

## 4. Normalizer 实现

- [ ] 4.1 实现工具名 → 核心类型映射表（Read/Edit/Glob/Grep/Bash/WebFetch/Task）
- [ ] 4.2 实现 Bash 命令启发式分类（检测 npm test/jest/pytest → run_test，否则 call_api）
- [ ] 4.3 实现 payload shaping：按核心类型 schema 提取字段（read_file/edit_file/search_code/run_test/open_browser/call_api/decision）
- [ ] 4.4 实现 edit_file 的 diff 计算（从 old_string/new_string 生成 unified diff）
- [ ] 4.5 实现顺序 event ID 分配（evt_NNNN）
- [ ] 4.6 实现 outcome 派生（exit 0=success、非零=failure、无 PostToolUse=cancelled）

## 5. Emitter 实现

- [ ] 5.1 实现文档组装：schema_version、session、events、actions、decisions
- [ ] 5.2 集成 ajv 校验 `schemas/agent-replay.schema.json`（依赖 #1 落地）
- [ ] 5.3 实现输出路径配置（默认 `./replay-sessions/<id>.agent-replay.json`，环境变量覆盖）
- [ ] 5.4 实现校验失败处理：不写文件，stderr 报告所有错误，非零退出
- [ ] 5.5 实现 session 元数据终结（ended_at、id、agent、model、goal）

## 6. Claude Code 集成

- [ ] 6.1 编写 `.claude/settings.json` hook 配置示例，指向 adapter 入口
- [ ] 6.2 编写安装说明文档 `docs/claude-code-setup.md`
- [ ] 6.3 手动测试：运行一次 Claude Code 会话，确认产出 `agent-replay.json`

## 7. 测试

- [ ] 7.1 单元测试：工具名映射表（覆盖所有核心类型 + 扩展类型）
- [ ] 7.2 单元测试：normalizer payload shaping（每种核心类型一个用例）
- [ ] 7.3 单元测试：outcome 派生（success/failure/cancelled）
- [ ] 7.4 单元测试：emitter schema 校验（合法文档通过、故意违规文档拒绝）
- [ ] 7.5 集成测试：用 mock hook 序列 + 样例 transcript 产出完整文档并通过 schema 校验
- [ ] 7.6 端到端测试：真实 Claude Code 会话产出文档含 ≥5 种核心事件类型 + token 数据

## 8. 收尾

- [ ] 8.1 运行 `openspec validate claude-code-event-collector` 通过
- [ ] 8.2 git commit：`feat(claude-code-adapter): collect events and emit agent-replay.json`
```

## openspec/changes/claude-code-event-collector/specs/claude-code-hook-adapter/spec.md

- Source: openspec/changes/claude-code-event-collector/specs/claude-code-hook-adapter/spec.md
- Lines: 1-62
- SHA256: 331e374da6be6e1df8616dd8b5cb47a1a8b154bc0e0068f9cf157dd13fb9baa2

```md
## ADDED Requirements

### Requirement: Hook registration and lifecycle

The adapter SHALL register Claude Code hooks (PreToolUse, PostToolUse, Stop, SessionStart) via the project's `.claude/settings.json` hook configuration. The adapter SHALL receive hook payloads as JSON on stdin and emit normalized events to an in-memory accumulator.

#### Scenario: SessionStart hook
- **WHEN** Claude Code fires SessionStart hook
- **THEN** the adapter SHALL initialize a session accumulator with `started_at` set to the hook timestamp
- **AND** SHALL record `agent: "claude-code"` and `agent_version` from the hook payload

#### Scenario: Stop hook triggers document emission
- **WHEN** Claude Code fires Stop hook
- **THEN** the adapter SHALL set `ended_at` on the session
- **AND** SHALL emit the complete `agent-replay.json` document to the configured output path

### Requirement: Tool call capture via PreToolUse/PostToolUse

The adapter SHALL capture tool invocations by pairing PreToolUse and PostToolUse hooks. Each tool call SHALL produce one event with:
- `type` derived from the tool name via the mapping table
- `timestamp` from the PreToolUse hook
- `outcome` derived from PostToolUse status (`success` if exit 0, `failure` otherwise)
- `payload` populated from the tool's input parameters

#### Scenario: Read tool captured as read_file
- **WHEN** Claude Code invokes the Read tool with `{ file_path: "/src/app.ts" }`
- **THEN** the adapter SHALL emit an event with `type: "read_file"` and `payload: { path: "/src/app.ts" }`

#### Scenario: Failed Bash command
- **WHEN** a Bash tool call exits with non-zero code
- **THEN** the adapter SHALL set `outcome: "failure"` on the event
- **AND** SHALL include the exit code in the payload

### Requirement: Nested tool call tracking

When Claude Code invokes the Task tool (sub-agent), the adapter SHALL track nested tool calls by setting `parent_event_id` on the sub-agent's events to the Task tool event's `id`.

#### Scenario: Sub-agent tool call
- **WHEN** the Task tool spawns a sub-agent that performs a Read
- **THEN** the sub-agent's Read event SHALL have `parent_event_id` set to the Task event's `id`
- **AND** nesting depth SHALL NOT be bounded

### Requirement: Tool name to core type mapping

The adapter SHALL maintain a static mapping from Claude Code tool names to `agent-replay.json` core event types:
- Read → read_file
- Edit, Write → edit_file
- Glob, Grep → search_code
- Bash → run_test (if command matches test framework) or call_api (otherwise)
- WebFetch, WebSearch → open_browser
- Task → triggers nested event tree (extension type `ext:claude-code:task`)

Tools without a core mapping SHALL be emitted as `ext:claude-code:<lowercase-tool-name>` extension events.

#### Scenario: Edit tool mapped to edit_file
- **WHEN** the Edit tool is invoked with a file path and diff
- **THEN** the adapter SHALL emit `type: "edit_file"` with `payload: { path, diff }`

#### Scenario: Plan tool emitted as extension
- **WHEN** the Plan tool is invoked
- **THEN** the adapter SHALL emit `type: "ext:claude-code:plan-tool"` (no core mapping)
- **AND** the payload SHALL be freeform
```

## openspec/changes/claude-code-event-collector/specs/claude-code-transcript-parser/spec.md

- Source: openspec/changes/claude-code-event-collector/specs/claude-code-transcript-parser/spec.md
- Lines: 1-53
- SHA256: 15e1f3aec2bc8180536df743dd0c5c0ab50a73176c54ed019c3f7965006aa833

```md
## ADDED Requirements

### Requirement: Transcript file discovery

The adapter SHALL locate the current session's transcript file(s) via Claude Code's documented transcript path. The parser SHALL gracefully handle missing transcript files by emitting a warning and continuing with Hook-only data.

#### Scenario: Transcript found
- **WHEN** a transcript file exists for the current session
- **THEN** the parser SHALL read and parse it to extract LLM call data and dialogue history

#### Scenario: Transcript missing
- **WHEN** no transcript file is found
- **THEN** the adapter SHALL emit a warning to stderr
- **AND** SHALL continue producing the document from Hook data only

### Requirement: LLM call token extraction

The parser SHALL extract token usage data from transcript LLM response entries. For each LLM call, the parser SHALL populate the corresponding event's `tokens` field with `input`, `output`, and (when available) `cache_read`, `cache_write`, `cost_usd`.

#### Scenario: LLM call with full token data
- **WHEN** a transcript entry contains input tokens, output tokens, cache stats, and cost
- **THEN** the parser SHALL populate all five `tokens` fields on the matching `llm_call` event

#### Scenario: LLM call with partial token data
- **WHEN** a transcript entry contains only input and output tokens
- **THEN** the parser SHALL set `tokens.input` and `tokens.output`
- **AND** SHALL omit `cache_read`, `cache_write`, `cost_usd`

### Requirement: Goal extraction from initial prompt

The parser SHALL extract the session `goal` from the first user message in the transcript. The goal SHALL be truncated to 500 characters if longer.

#### Scenario: Goal extracted
- **WHEN** the transcript's first user message is "Implement issue #123: add login page"
- **THEN** the session `goal` SHALL be set to that text (or truncated prefix if >500 chars)

#### Scenario: Empty transcript
- **WHEN** the transcript contains no user messages
- **THEN** the `goal` field SHALL be omitted

### Requirement: Transcript format resilience

The parser SHALL tolerate unknown fields and structural variations in transcript files. Unknown fields SHALL be ignored rather than causing parse failures.

#### Scenario: Unknown field in transcript
- **WHEN** a transcript entry contains a field not recognized by the parser
- **THEN** the parser SHALL skip that field
- **AND** SHALL continue parsing the rest of the entry

#### Scenario: Malformed transcript entry
- **WHEN** a transcript entry is not valid JSON
- **THEN** the parser SHALL log a warning with the entry's line number
- **AND** SHALL skip the entry and continue
```

## openspec/changes/claude-code-event-collector/specs/replay-document-emitter/spec.md

- Source: openspec/changes/claude-code-event-collector/specs/replay-document-emitter/spec.md
- Lines: 1-60
- SHA256: 336fde1ceb33b429a8dd836bdf2c4f59431fd0d04acfc513f300ab6cab614403

```md
## ADDED Requirements

### Requirement: Document assembly

The emitter SHALL assemble a complete `agent-replay.json` document from the accumulated session data, including `schema_version: "0.1.0"`, `session`, `events`, and (when populated) `actions` and `decisions` arrays. The document SHALL be valid against `schemas/agent-replay.schema.json` from `agent-replay-data-standard`.

#### Scenario: Complete document emitted
- **WHEN** the Stop hook fires and the session has accumulated events
- **THEN** the emitter SHALL produce a JSON document with all required top-level fields
- **AND** the document SHALL pass validation against the v0.1.0 schema

#### Scenario: Empty session
- **WHEN** the Stop hook fires but no events were captured
- **THEN** the emitter SHALL produce a document with an empty `events` array
- **AND** SHALL be invalid per schema (events minimum 1) — the emitter SHALL log a warning and skip output

### Requirement: Schema validation before write

The emitter SHALL validate the assembled document against `schemas/agent-replay.schema.json` before writing to disk. If validation fails, the emitter SHALL NOT write the document and SHALL report all validation errors to stderr.

#### Scenario: Valid document written
- **WHEN** the assembled document passes schema validation
- **THEN** the emitter SHALL write the document to the configured output path as pretty-printed JSON

#### Scenario: Invalid document rejected
- **WHEN** the assembled document fails validation (e.g., orphan action_id)
- **THEN** the emitter SHALL NOT write the file
- **AND** SHALL print all validation errors to stderr
- **AND** SHALL exit with non-zero status

### Requirement: Output path configuration

The emitter SHALL write to a configurable output path, defaulting to `./replay-sessions/<session-id>.agent-replay.json`. The path SHALL be creatable if the parent directory does not exist.

#### Scenario: Default output path
- **WHEN** no output path is configured
- **THEN** the emitter SHALL write to `./replay-sessions/<session-id>.agent-replay.json`
- **AND** SHALL create the `replay-sessions` directory if missing

#### Scenario: Custom output path
- **WHEN** an output path is configured via environment variable or hook config
- **THEN** the emitter SHALL write to that path
- **AND** SHALL create parent directories as needed

### Requirement: Session metadata finalization

The emitter SHALL finalize session metadata at emission time:
- `ended_at` set to Stop hook timestamp
- `id` set to a generated session UUID or Claude Code session identifier
- `agent`, `agent_version`, `model` populated from accumulated data
- `goal` populated from transcript (if parsed) or omitted

#### Scenario: Full session metadata
- **WHEN** the session has Hook and Transcript data
- **THEN** the emitter SHALL populate all session fields including `goal`

#### Scenario: Hook-only session
- **WHEN** no transcript was available
- **THEN** the emitter SHALL omit `goal`
- **AND** SHALL still populate `agent`, `agent_version`, `model`, `started_at`, `ended_at`
```

## openspec/changes/claude-code-event-collector/specs/replay-event-normalizer/spec.md

- Source: openspec/changes/claude-code-event-collector/specs/replay-event-normalizer/spec.md
- Lines: 1-55
- SHA256: f2bc7011fd8a097b09dfb6bf760102c5850e33f6d4e936c45b8aa2ca84162950

```md
## ADDED Requirements

### Requirement: Raw event to envelope mapping

The normalizer SHALL map each raw Claude Code event (from Hook or Transcript) to an `agent-replay.json` event object with all required envelope fields: `id`, `timestamp`, `type`, `outcome`. Optional fields (`action_id`, `decision_id`, `parent_event_id`, `tokens`) SHALL be populated only when the source data provides them.

#### Scenario: Hook event normalized
- **WHEN** a PreToolUse/PostToolUse hook pair is received for a Read tool
- **THEN** the normalizer SHALL produce an event with `id` (sequential), `timestamp` (from PreToolUse), `type: "read_file"`, `outcome` (from PostToolUse status)

#### Scenario: Transcript LLM call normalized
- **WHEN** a transcript LLM response entry is parsed
- **THEN** the normalizer SHALL produce an `llm_call` event with `tokens` populated from the transcript

### Requirement: Sequential event ID assignment

The normalizer SHALL assign event IDs in the form `evt_<4-digit-counter>` (e.g., `evt_0001`, `evt_0002`), incrementing monotonically as events are processed. IDs SHALL be unique within the session.

#### Scenario: ID uniqueness
- **WHEN** 100 events are normalized in a session
- **THEN** each event SHALL have a unique `evt_NNNN` ID
- **AND** IDs SHALL be assigned in processing order

### Requirement: Outcome derivation

The normalizer SHALL derive event `outcome` from source signals:
- Hook PostToolUse exit code 0 → `success`
- Hook PostToolUse non-zero exit → `failure`
- Hook PreToolUse received but no PostToolUse (interrupted) → `cancelled`
- Transcript entries without status → default `success`

#### Scenario: Interrupted tool call
- **WHEN** a PreToolUse hook fires but no matching PostToolUse arrives
- **THEN** the normalizer SHALL set `outcome: "cancelled"`

### Requirement: Payload shaping per core type

The normalizer SHALL shape the `payload` object according to the core type's schema:
- read_file: extract `path` from tool input; include `bytes` if available
- edit_file: extract `path` and `diff`; include `bytes_added`/`bytes_removed` if computable
- search_code: extract `query`; include `scope` and `match_count` if available
- run_test: extract `command` and `exit_code`; include `duration_ms` if available
- open_browser: extract `url`; include `purpose` if available
- call_api: extract `endpoint` and `method`; include `status_code` and `duration_ms`
- llm_call: no payload fields required (token data in envelope)
- decision: extract `chosen`, `rejected`, `rationale` from Plan tool output

#### Scenario: edit_file payload shaped
- **WHEN** an Edit tool call has input `{ file_path: "/a.ts", old_string: "x", new_string: "y" }`
- **THEN** the normalizer SHALL produce `payload: { path: "/a.ts", diff: "<computed unified diff>" }`

#### Scenario: Extension event payload freeform
- **WHEN** a tool has no core mapping (e.g., Plan)
- **THEN** the normalizer SHALL pass through the raw tool input as freeform `payload`
- **AND** SHALL NOT validate against any core schema
```

