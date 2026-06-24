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
