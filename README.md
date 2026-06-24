# Agent Replay

> Agent 领域的 OpenTelemetry —— 统一 AI Agent 会话的可观测数据标准。

Agent Replay 定义 `agent-replay.json` 数据标准，让 Claude Code、Codex、Cursor 等 AI 编码工具的会话（思考、决策、工具调用、代码修改、token 消耗）以统一格式被采集、存储、回放、分析。

## 当前状态

本仓库处于 v0.1.0 起步阶段。首个 change `agent-replay-data-standard` 定义数据契约（schema + 校验器 + 文档），后续 change 将实现采集器、存储、回放 UI。

| Change | 状态 | 说明 |
|--------|------|------|
| `agent-replay-data-standard` | 进行中 | v0.1.0 数据标准（本 change） |
| `claude-code-event-collector` | 规划中 | Claude Code 采集器 |
| `replay-storage-sqlite` | 规划中 | SQLite 存储 |
| `replay-viewer-web` | 规划中 | Web 回放 UI |

## 仓库结构

```
schemas/              机器可读 JSON Schema（权威来源）
  agent-replay.schema.json
  events/             8 个核心事件 payload schema
src/validator/        TypeScript 校验器（结构 + 引用 + tokens 三层）
examples/             3 个样例 agent-replay.json 文档
test/                 node:test 测试 + 11 个负面用例 fixtures
docs/data-standard.md 人类可读规范
```

## 数据标准五层模型

| 层 | 载体 | 必需 |
|----|------|------|
| Event | `events[]` | 是 |
| Action | `actions[]` | 否 |
| Decision | `decisions[]` | 否 |
| Session | `session` | 是 |
| Replay | 文档本身 | 是 |

详见 `docs/data-standard.md`。

## 如何运行校验

```bash
# 安装依赖
npm install

# 运行全部测试（schema 加载 + 校验器单元测试 + 样例校验 + 11 负面用例）
npm test
```

测试栈：Node 20+ 内置 `node --test`，TypeScript 用 tsx 运行，校验用 ajv 8.x（draft-07）。

## 校验一个 agent-replay.json 文档

```typescript
import { validateDocument } from './src/validator/index.ts';
import { readFileSync } from 'node:fs';

const doc = JSON.parse(readFileSync('path/to/agent-replay.json', 'utf8'));
const errors = validateDocument(doc);
if (errors.length === 0) {
  console.log('文档有效');
} else {
  console.error('校验失败:', errors);
}
```

`validateDocument` 执行三层校验（结构 / 引用完整性 / tokens 放置），全部执行非短路，返回所有错误。

## License

MIT
