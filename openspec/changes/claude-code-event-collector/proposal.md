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
