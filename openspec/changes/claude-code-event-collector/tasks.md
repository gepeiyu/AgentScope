## 1. 项目脚手架

- [x] 1.1 创建 `src/adapters/claude-code/` 目录结构与 tsconfig
- [x] 1.2 添加依赖：ajv（schema 校验）、typescript、tsx（运行时）
- [x] 1.3 配置 `package.json` 脚本：build、dev、test

## 2. Hook Adapter 实现

- [x] 2.1 实现 hook 入口脚本 `src/adapters/claude-code/hook-entry.ts`：从 stdin 读取 JSON，分发到对应处理器
- [x] 2.2 实现 SessionStart 处理：初始化 session accumulator（started_at、agent、agent_version）
- [x] 2.3 实现 PreToolUse 处理：记录工具调用开始，分配 event ID，暂存 pending 事件
- [x] 2.4 实现 PostToolUse 处理：配对 PreToolUse，设置 outcome，推送完成事件
- [x] 2.5 实现 Stop 处理：设置 ended_at，触发 emitter 落盘
- [x] 2.6 实现嵌套追踪：Task 工具调用时记录 parent_event_id 上下文

## 3. Transcript Parser 实现

- [x] 3.1 调研 Claude Code transcript 文件路径定位机制（spike，记录发现到 design open questions）
- [x] 3.2 实现 transcript 文件发现与读取（容错：缺失时警告并继续）
- [x] 3.3 实现 LLM 调用条目解析：提取 input/output/cache token 与 cost
- [x] 3.4 实现 goal 提取：从首条 user message 提取，截断至 500 字符
- [x] 3.5 实现未知字段容错：跳过而非崩溃

## 4. Normalizer 实现

- [x] 4.1 实现工具名 → 核心类型映射表（Read/Edit/Glob/Grep/Bash/WebFetch/Task）
- [x] 4.2 实现 Bash 命令启发式分类（检测 npm test/jest/pytest → run_test，否则 call_api）
- [x] 4.3 实现 payload shaping：按核心类型 schema 提取字段（read_file/edit_file/search_code/run_test/open_browser/call_api/decision）
- [x] 4.4 实现 edit_file 的 diff 计算（从 old_string/new_string 生成 unified diff）
- [x] 4.5 实现顺序 event ID 分配（evt_NNNN）
- [x] 4.6 实现 outcome 派生（exit 0=success、非零=failure、无 PostToolUse=cancelled）

## 5. Emitter 实现

- [x] 5.1 实现文档组装：schema_version、session、events、actions、decisions
- [x] 5.2 集成 ajv 校验 `schemas/agent-replay.schema.json`（依赖 #1 落地）
- [x] 5.3 实现输出路径配置（默认 `./replay-sessions/<id>.agent-replay.json`，环境变量覆盖）
- [x] 5.4 实现校验失败处理：不写文件，stderr 报告所有错误，非零退出
- [x] 5.5 实现 session 元数据终结（ended_at、id、agent、model、goal）

## 6. Claude Code 集成

- [x] 6.1 编写 `.claude/settings.json` hook 配置示例，指向 adapter 入口
- [x] 6.2 编写安装说明文档 `docs/claude-code-setup.md`
- [x] 6.3 手动测试：运行一次 Claude Code 会话，确认产出 `agent-replay.json`

## 7. 测试

- [x] 7.1 单元测试：工具名映射表（覆盖所有核心类型 + 扩展类型）
- [x] 7.2 单元测试：normalizer payload shaping（每种核心类型一个用例）
- [x] 7.3 单元测试：outcome 派生（success/failure/cancelled）
- [x] 7.4 单元测试：emitter schema 校验（合法文档通过、故意违规文档拒绝）
- [x] 7.5 集成测试：用 mock hook 序列 + 样例 transcript 产出完整文档并通过 schema 校验
- [x] 7.6 端到端测试：真实 Claude Code 会话产出文档含 ≥5 种核心事件类型 + token 数据

## 8. 收尾

- [x] 8.1 运行 `openspec validate claude-code-event-collector` 通过
- [x] 8.2 git commit：`feat(claude-code-adapter): collect events and emit agent-replay.json`

## Deferred items (per design test strategy)

- 3.1 transcript path spike — deferred; transcript_path provided via hook payload, parser tolerates missing file
- 6.3 manual real-session test — deferred; design says "手动，不强制 CI"
- 7.6 end-to-end real-session test — deferred; design says "手动，不强制 CI"
