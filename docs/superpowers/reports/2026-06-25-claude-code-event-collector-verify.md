# 验证报告：claude-code-event-collector

- Change: claude-code-event-collector
- Date: 2026-06-25
- verify_mode: full
- Branch: feature/20260625/claude-code-event-collector
- Base ref: 3e6ef057aafb5c1d56449570f956e298bca4d17c
- Head: e3441f5

## 规模评估

- Tasks: 36（openspec tasks.md）
- Delta specs: 4 capabilities（claude-code-hook-adapter, claude-code-transcript-parser, replay-event-normalizer, replay-document-emitter）
- Scenarios: 29
- Changed files: 42（提交区间 3e6ef057..HEAD）
- → full 验证模式

## 检查项

### 1. tasks.md 全部完成

`grep -c "^- \[ \]" openspec/changes/claude-code-event-collector/tasks.md` = 0

3 项手动测试（3.1 transcript path spike、6.3 手动真实会话、7.6 端到端真实会话）按 Design Doc 测试策略标记为 deferred，附理由记录于 tasks.md 末尾。

### 2. 实现符合 OpenSpec design.md 高层决策

| Design Decision | 状态 | 证据 |
|---|---|---|
| NDJSON 状态文件（崩溃安全） | ✅ | state-store.ts appendEvent/readAllEvents |
| llm_call 从 transcript 派生 | ✅ | transcript-parser.ts extractLLMCalls + normalizer.ts createLLMCallEvents |
| 宽容 hook parser | ✅ | hook-entry.ts parseHookInput（字段缺失→默认值+stderr 警告） |
| session.id = hook session_id，UUIDv4 回退 | ✅ | hook-entry.ts handleSessionStart/handleStop |
| 静态工具名映射表 | ✅ | tool-mapping.ts TOOL_MAPPING |
| Bash test 启发式 | ✅ | tool-mapping.ts isTestCommand（npm test/jest/pytest/cargo test/go test） |
| 顺序 event ID evt_NNNN | ✅ | normalizer.ts assignEventIds |
| 未配对 Pre → cancelled | ✅ | normalizer.ts pairPrePostEvents + normalizeEvents |
| Schema 校验集成 | ✅ | emitter.ts import validateDocument from ../../validator/index.js |
| 校验失败→不写文件+非零退出 | ✅ | emitter.ts emitDocument + hook-entry.ts handleStop process.exit(1) |

### 3. 实现符合 Design Doc

Design Doc: `docs/superpowers/specs/2026-06-25-claude-code-event-collector-design.md`

- 5 模块架构（hook-entry, state-store, transcript-parser, normalizer, emitter）✅ 全部实现
- 工具映射表（Read→read_file, Edit/Write→edit_file, Glob/Grep→search_code, Bash→run_test/call_api, WebFetch/WebSearch→open_browser, Task→ext:claude-code:task, Plan→ext:claude-code:plan-tool）✅
- 处理流程（SessionStart→Pre/Post→Stop 组装）✅
- 嵌套工具调用策略（v0.1 保守：不确定时 parent_event_id 留空）✅

### 4. 能力规格场景全部通过

29 scenarios 跨 4 capabilities，由 83 个测试覆盖（单元 + 集成）。关键场景映射：

- claude-code-hook-adapter: SessionStart/Stop hook、Read/Bash 捕获、嵌套、工具名映射 → hook-entry.test.ts, tool-mapping.test.ts
- claude-code-transcript-parser: 文件发现、token 提取、goal 提取、容错 → transcript-parser.test.ts
- replay-event-normalizer: 配对、outcome 派生、payload shaping、ID 分配 → normalizer.test.ts
- replay-document-emitter: 组装、schema 校验、空 session 拒绝、输出路径 → emitter.test.ts

### 5. proposal.md 目标已满足

- ✅ Claude Code Hook 适配层：hook-entry.ts
- ✅ Transcript 解析器：transcript-parser.ts
- ✅ 事件归一化器：normalizer.ts
- ✅ Session 元数据生成：hook-entry.ts handleSessionStart
- ✅ Token 采集：transcript-parser.ts extractLLMCalls
- ⚠️ 嵌套工具调用追踪（parent_event_id）：v0.1 保守策略，不确定时留空（Design Doc 明确接受）
- ✅ 文档输出器：emitter.ts
- ✅ 扩展事件类型：ext:claude-code:task, ext:claude-code:plan-tool

### 6. delta spec 与 design doc 无矛盾

无 Spec Patch（brainstorm-summary.md 明确记录"无"）。Build 阶段未修改 delta spec 结构。

### 7. Design Doc 可定位

`docs/superpowers/specs/2026-06-25-claude-code-event-collector-design.md` 存在，frontmatter 包含 comet_change、role: technical-design、canonical_spec: openspec。

## 构建与测试

| 检查 | 命令 | 结果 |
|---|---|---|
| TypeScript 类型检查 | `npx tsc --noEmit` | exit 0 ✅ |
| 测试套件 | `npm test` | 83/83 pass, 0 fail ✅ |
| OpenSpec 验证 | `openspec validate claude-code-event-collector` | "Change is valid" ✅ |
| 安全扫描 | grep hardcoded secrets | 仅 token 计数字段，无密钥 ✅ |

## 代码审查

最终 whole-branch review（opus 模型）结论：**Ready to merge: Yes**
- Critical: 0
- Important: 0
- Minor: 3（均 deferred，不阻塞合并）
  1. normalizer.ts:158 — messages_count 语义（v0.1 可接受）
  2. normalizer.ts:23-34 — computeDiff 简化实现（v0.1 可接受）
  3. hook-entry 集成测试 ~18s（可接受 tradeoff）

## 验证结论

**PASS** — 全部 7 项检查通过，无 CRITICAL 或 IMPORTANT 问题。

## Deferred 项

- 3.1 transcript path spike — hook payload 提供 transcript_path，parser 容错缺失文件
- 6.3 手动真实会话测试 — Design Doc 标注"手动，不强制 CI"
- 7.6 端到端真实会话测试 — Design Doc 标注"手动，不强制 CI"

这 3 项不阻塞归档，归档后可在真实 Claude Code 会话中验证。
