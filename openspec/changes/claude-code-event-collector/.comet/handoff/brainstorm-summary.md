# Brainstorm Summary

- Change: claude-code-event-collector
- Date: 2026-06-25

## 确认的技术方案

Claude Code adapter，双数据源（Hook + Transcript）+ NDJSON 状态文件 + Stop 时组装。

**数据流**：Hook（SessionStart/PreToolUse/PostToolUse/Stop）→ 极薄 hook-entry 分发 → state-store 追加原始事件到 `./replay-sessions/<sid>.events.ndjson`（append-only，崩溃安全）→ Stop 时读 NDJSON + 解析 transcript（提取 llm_call + goal）→ normalizer 归一化（工具名映射 + payload shaping + outcome 派生 + event ID 分配）→ emitter 组装文档 + ajv 校验（复用 #1 validateDocument）+ 写出 `./replay-sessions/<sid>.agent-replay.json`。

**模块边界**（5 个，单一职责）：
- `hook-entry.ts`：stdin → JSON → 分发；极薄 I/O 调度
- `state-store.ts`：NDJSON append/read + session 元数据读写
- `transcript-parser.ts`：定位 + 解析 transcript，提取 llm_call + goal
- `normalizer.ts`：工具名映射 + payload shaping + outcome 派生 + event ID 分配
- `emitter.ts`：组装文档 + ajv 校验 + 写文件

**继承 OpenSpec design.md 的 6 项决策**（全部接受）：双数据源、TypeScript、顺序 event ID、静态工具名映射表、decision 保守采集、实时累积 + Stop 落盘。

**4 项 brainstorm 补充决策**：
1. NDJSON 状态文件（修正 spec 的"内存累积"表述——每次 hook 是独立进程，无跨 hook 内存状态）
2. llm_call 事件全部从 transcript 派生（Hook 不产生 llm_call；Stop 时按时间戳插入事件流）
3. 宽容 hook parser（可选链访问字段，缺失用默认值 + stderr 警告，运行时自适应未确认的 payload schema）
4. session.id = hook session_id 优先，UUIDv4 回退

## 关键取舍与风险

- **[取舍] NDJSON 追加 vs 纯 Stop 组装** → 选 NDJSON：崩溃不丢已累积事件，hook 入口极薄，组装逻辑集中在 Stop
- **[取舍] llm_call 从 transcript vs hook** → 选 transcript：hook 主要捕获工具调用，token 数据可靠源是 transcript
- **[风险] Hook payload schema 未完全确认** → 宽容 parser + 运行时警告；真实会话首次运行后据实际字段调整
- **[风险] Transcript 格式版本变化** → parser 容错，未知字段忽略；CI 用多版本样例
- **[风险] Task 子调用 parent_event_id 推断** → 用 session_id 差异或 hook 上下文栈推断；不确定时留空（schema 允许）
- **[风险] #1 schema 依赖** → #1 已归档，`schemas/` 可用，`validateDocument` 可直接 import

## 测试策略

- **单元测试**：工具名映射表（全核心类型 + 扩展）、payload shaping（每类型 1 例）、outcome 派生（success/failure/cancelled）、diff 计算、event ID 唯一性
- **集成测试**：mock hook 序列 → NDJSON → 组装 → schema 校验通过
- **transcript 测试**：固定样例（含/不含 token、含/不含 goal）验证解析
- **负面测试**：transcript 缺失（警告 + hook-only）、空 session（emitter 拒绝写出）、校验失败（不写文件 + 非零退出）
- **端到端**：真实 Claude Code 会话产出含 ≥5 核心事件 + token（手动，不强制 CI）
- **栈**：复用 #1 的 `node:test` + tsx + ajv；schema 校验直接 import `validateDocument`

## Spec Patch

无。4 项补充决策是实现层面，不改变 delta spec 需求或验收场景。spec 的"内存累积"表述在 Design Doc 中修正为"NDJSON 文件累积"，属实现细节澄清，不构成 spec 变更。
