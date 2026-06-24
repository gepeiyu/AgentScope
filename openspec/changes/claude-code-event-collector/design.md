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
- **[Risk] Bash 命令分类启发式误判** → Mitigation: 仅检测明确 test 框架命令（npm test/jest/pytest），其余归 call_api；误判不阻塞，留给 #5 修正
- **[Trade-off] 内存累积 vs 流式** → 接受：单会话事件量可控，落盘简单
- **[Trade-off] 保守 decision 采集会漏掉隐式决策** → 接受：#5 延迟派生补齐

## Migration Plan

无迁移——新功能。adapter 作为 Claude Code hook 注册，用户需在 settings.json 配置 hook 指向 adapter 脚本。

## Open Questions

- **Claude Code Hook API 的精确事件清单**：需 spike 调研（PreToolUse/PostToolUse/Stop/SessionStart 各提供哪些字段）
- **Transcript 文件路径定位**：Claude Code 将 transcript 存于何处？需调研
- **sub-agent（Task 工具）的嵌套边界**：Task 内部事件是否能通过 hook 捕获，还是只能从 sub-agent 自己的 transcript 提取？
- **cost_usd 的来源**：Claude Code 是否暴露每次调用的成本，还是需从 token 数估算？
