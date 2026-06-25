---
comet_change: claude-code-event-collector
role: technical-design
canonical_spec: openspec
archived-with: 2026-06-25-claude-code-event-collector
status: final
---

# Design Doc: claude-code-event-collector

## 概述

本 change 实现第一个 adapter，从 Claude Code 会话采集事件并产出符合 `agent-replay.json` v0.1.0 契约（#1 已归档）的文档。双数据源（Hook 实时工具调用 + Transcript LLM 数据）+ NDJSON 状态文件 + Stop 时组装校验落盘。

OpenSpec delta spec（`specs/claude-code-hook-adapter/`、`specs/claude-code-transcript-parser/`、`specs/replay-event-normalizer/`、`specs/replay-document-emitter/`）是 canonical spec，本 Design Doc 补充实现层面的技术决策。

## 已确认的实现决策

### 决策 1：NDJSON 状态文件（修正 spec 的"内存累积"表述）

**选择**：每次 hook 调用是独立进程，无跨 hook 内存状态。用 `./replay-sessions/<session-id>.events.ndjson` 作为 append-only 状态文件：SessionStart 创建文件 + 写 session 元数据首行；每次 Pre/PostToolUse append 原始事件；Stop 时 read all + 组装。

**实现**：
- `state-store.ts` 提供 `appendEvent(sid, rawEvent)` 和 `readAllEvents(sid)` 两个函数
- 每行一个 JSON 对象（NDJSON），崩溃安全（已写行不丢）
- session 元数据（started_at、agent、agent_version、model、transcript_path）存在单独的 `<sid>.session.json` 或作为 NDJSON 首行（特殊 `__session__` 标记）

**理由**：spec 原文"内存中累积"在 hook 每次独立进程的约束下不可行。NDJSON 追加是崩溃安全、简单、可调试的方案。hook 是顺序触发的（Claude Code 单线程工具调用），无需并发锁。

**备选**：A. daemon 进程（放弃，v0.1 过度设计进程生命周期管理）；B. 纯 Stop 时从 transcript 重建（放弃，丢失 hook 的精确工具调用时序）。

### 决策 2：llm_call 事件全部从 transcript 派生

**选择**：Hook 不产生 `llm_call` 事件。Stop 时 `transcript-parser` 解析 transcript 的 assistant 响应条目，每个生成一个 `llm_call` 事件（含 `tokens`：input/output/cache_read/cache_write/cost_usd），按时间戳插入到事件流的正确位置。

**实现**：
- transcript 每条 assistant 响应含 `usage` 字段（input_tokens/output_tokens/cache_creation_input_tokens/cache_read_input_tokens）
- `cost_usd` 若 transcript 不提供则省略（tokens schema 允许）
- llm_call 事件的 `id` 继续顺序递增（evt_NNNN），时间戳取 transcript 条目时间
- 插入排序：hook 事件 + llm_call 事件按 timestamp 统一排序后分配最终 ID

**理由**：Hook 主要捕获工具调用，token 数据可靠源是 transcript。Decision 1 的"Hook 为主干"对 llm_call 事件不适用——这是 brainstorming 发现的 spec 措辞缺口，实现上以 transcript 为 llm_call 唯一源。

### 决策 3：宽容 hook parser

**选择**：`hook-entry.ts` 用可选链访问 stdin JSON 的 `tool_name`/`tool_input`/`session_id`/`transcript_path`/`timestamp` 等字段；任一缺失时用默认值（timestamp=Date.now()、session_id=UUIDv4、tool_name="unknown"）并 stderr 警告。

**实现**：
- 不依赖文档化的 payload schema，运行时自适应
- 首次真实会话运行后，根据实际收到的字段调整 parser（记录到 design open questions）
- 未知字段保留在 raw event 中，供 normalizer 决定是否使用

**理由**：Claude Code hook payload schema 未完全公开确认。宽容 parser 让 adapter 在字段缺失时不崩溃，首次运行即可工作，后续据实调整。

### 决策 4：session.id = hook session_id 优先，UUIDv4 回退

**选择**：优先用 hook payload 的 `session_id` 字段；缺失时生成 UUIDv4。状态文件路径 `./replay-sessions/<id>.events.ndjson` 用此 id。

**理由**：与 Claude Code 原生会话对齐，便于 cross-reference。UUID 回退保证 hook 不提供 session_id 时仍能工作。

### 决策 5-9：继承 OpenSpec design.md 的 6 项决策（全部接受）

- **决策 5（原 Decision 1）**：双数据源（Hook 为主，Transcript 为辅）——Hook 提供工具调用，Transcript 提供 llm_call + goal
- **决策 6（原 Decision 2）**：TypeScript + Node.js + tsx 运行时
- **决策 7（原 Decision 3）**：顺序 event ID `evt_<4-digit-counter>`，Stop 时统一分配
- **决策 8（原 Decision 4）**：静态工具名映射表（见下方）
- **决策 9（原 Decision 5）**：decision 保守采集（仅 Plan 工具或显式决策文本）
- **决策 10（原 Decision 6）**：实时累积（NDJSON）+ Stop 落盘

## 工具名映射表

| Claude Code 工具 | 核心类型 | payload 映射 |
|------------------|----------|------|
| Read | `read_file` | `path` = `file_path`；`bytes` 若 hook 提供 |
| Edit, Write | `edit_file` | `path` = `file_path`；`diff` 从 `old_string`/`new_string` 计算 unified diff |
| Glob, Grep | `search_code` | `query` = `pattern`；`scope` 若提供 |
| Bash（test 启发式：npm test/jest/pytest/cargo test） | `run_test` | `command` = `command`；`exit_code` 从 PostToolUse；`duration_ms` 若可算 |
| Bash（其他） | `call_api` | `endpoint` = "bash"；`method` = "POST"；`status_code` = exit code |
| WebFetch, WebSearch | `open_browser` | `url` = `url`；`purpose` 若提供 |
| Task | `ext:claude-code:task` | 子调用 `parent_event_id` 指向此事件 |
| Plan | `ext:claude-code:plan-tool` + 派生 `decision` 事件 | freeform payload |
| 其他未映射工具 | `ext:claude-code:<lowercase-name>` | freeform payload |

Bash test 启发式：检查 command 是否匹配 `(^|\s)(npm test|npx jest|pytest|cargo test|go test)(\s|$)`。

## 产物文件结构

```
src/adapters/claude-code/
├── hook-entry.ts              # stdin → JSON → 分发到 handlers
├── state-store.ts             # NDJSON append/read + session 元数据
├── transcript-parser.ts       # transcript 定位 + 解析（llm_call + goal）
├── normalizer.ts              # 工具名映射 + payload shaping + outcome + ID
├── emitter.ts                 # 组装文档 + ajv 校验 + 写文件
├── tool-mapping.ts            # 静态映射表 + Bash 启发式
├── types.ts                   # RawEvent, NormalizedEvent, SessionState 类型
└── index.ts                   # 公共导出

test/
├── tool-mapping.test.ts       # 映射表覆盖
├── normalizer.test.ts         # payload shaping 每类型
├── state-store.test.ts        # NDJSON 读写
├── transcript-parser.test.ts  # 样例 transcript 解析
├── emitter.test.ts            # 组装 + 校验
├── hook-entry.test.ts         # 宽容 parser
├── integration.test.ts        # mock hook 序列 → 完整文档
└── fixtures/
    ├── transcript-full.json   # 含 token + goal
    ├── transcript-partial.json # 仅 input/output token
    ├── transcript-empty.json  # 无 user message
    └── hook-sequence/         # mock hook 事件序列

.claude/settings.json          # hook 注册配置示例
docs/claude-code-setup.md      # 安装说明
```

## 处理流程

```
SessionStart hook
  → hook-entry 读 stdin JSON（宽容 parser）
  → state-store 创建 ./replay-sessions/<sid>.events.ndjson
  → 写 session 元数据（started_at, agent, agent_version, model, transcript_path）

PreToolUse hook
  → hook-entry 读 stdin
  → state-store append { phase: "pre", tool_name, tool_input, timestamp, pending_id }

PostToolUse hook
  → hook-entry 读 stdin
  → state-store append { phase: "post", tool_name, exit_code, response, timestamp }
  （配对在 Stop 时做，hook 入口不维护 pending 状态）

Stop hook
  → hook-entry 读 stdin
  → state-store readAllEvents(sid)
  → transcript-parser 解析 transcript（llm_call 事件 + goal）
  → normalizer:
      - 配对 Pre/PostToolUse（按 tool_name + 时间邻近）
      - 未配对的 Pre → outcome: "cancelled"
      - 工具名映射 + payload shaping
      - 合并 llm_call 事件，按 timestamp 排序
      - 分配 evt_NNNN ID
      - Task 子调用推断 parent_event_id
  → emitter:
      - 组装 { schema_version, session, events, actions?, decisions? }
      - import { validateDocument } from '#1 src/validator'
      - 校验失败 → stderr 报告 + 非零退出，不写文件
      - 校验通过 → 写 ./replay-sessions/<sid>.agent-replay.json
```

## 嵌套工具调用（Task / sub-agent）

Claude Code 的 Task 工具触发子 agent。实现策略：

1. Task 工具调用产生 `ext:claude-code:task` 事件
2. 子 agent 的 hook 调用（PreToolUse/PostToolUse）的 `session_id` 可能与父 session 不同（待验证）
3. 若 session_id 不同：state-store 用子 session_id 写独立 NDJSON；Stop 时检测父子关系，把子事件 parent_event_id 指向 Task 事件
4. 若 session_id 相同：用 hook 上下文栈（Task Pre → 子事件 → Task Post）推断嵌套
5. 不确定时：parent_event_id 留空（schema 允许，不违规）

**v0.1 保守策略**：优先策略 4（上下文栈），验证不了就不设 parent_event_id。不强行猜测。

## 校验与 #1 依赖

直接 import 已归档 #1 的校验器：

```typescript
import { validateDocument } from '../../../src/validator/index.ts';
```

- `schemas/agent-replay.schema.json` 已在 `schemas/` 可用
- emitter 组装后调用 `validateDocument(doc)`，空数组 = 通过
- 失败时打印所有 errors，不写文件，exit 1

## 关键取舍与风险

- **[取舍] NDJSON 追加 vs 纯 Stop 组装** → 选 NDJSON：崩溃安全，hook 入口极薄
- **[取舍] llm_call 从 transcript vs hook** → 选 transcript：token 数据可靠源
- **[取舍] 宽容 parser vs spike 锁定 contract** → 选宽容 parser：首跑即可工作，后续据实调整
- **[风险] Hook payload schema 未确认** → 宽容 parser + 运行时警告；首次真实运行后调整
- **[风险] Transcript 格式版本变化** → parser 容错，未知字段忽略；CI 多版本样例
- **[风险] Task 子调用 parent_event_id 推断** → 上下文栈优先，不确定时留空
- **[风险] Bash test 启发式误判** → 明确标注启发式规则，测试覆盖正/负例
- **[风险] #1 schema 变更** → #1 已归档，schema 稳定；若 v0.2 变更需 adapter 跟进

## 测试策略

- **单元测试**：
  - `tool-mapping.test.ts`：全核心类型 + 扩展类型映射；Bash test 启发式正/负例
  - `normalizer.test.ts`：每核心类型 payload shaping；outcome 派生（success/failure/cancelled）；diff 计算
  - `state-store.test.ts`：NDJSON append/read；session 元数据读写；event ID 唯一性
  - `transcript-parser.test.ts`：full/partial/empty transcript；goal 截断 500 字符；未知字段容错
  - `hook-entry.test.ts`：宽容 parser（字段缺失用默认值 + 警告）
  - `emitter.test.ts`：合法文档通过 + 写出；非法文档拒绝 + 非零退出；空 session 拒绝
- **集成测试**：mock hook 序列（SessionStart + 3 对 Pre/Post + Stop）→ 完整文档通过 schema 校验
- **端到端**：手动运行真实 Claude Code 会话，确认产出含 ≥5 核心事件 + token 数据（不强制 CI）
- **运行**：`npm test` → `node --test --import tsx "test/*.test.ts"`

## Spec Patch

无。4 项 brainstorm 补充决策（NDJSON 状态、llm_call 源、宽容 parser、session ID）是实现层面，不改变 delta spec 需求或验收场景。spec 的"内存累积"措辞在 Design Doc 中修正为"NDJSON 文件累积"，属实现细节澄清。

## Open Questions（实现阶段再决）

- Claude Code hook payload 的确切字段清单（首次真实运行后记录）
- Task 子调用是否带独立 session_id（待验证）
- transcript 中 `cost_usd` 是否可靠提供（若不，v0.1 省略）
- Bash test 启发式的完整命令模式清单（npm test/jest/pytest/cargo test/go test 之外的）
