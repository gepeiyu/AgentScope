---
comet_change: replay-storage-sqlite
role: technical-design
canonical_spec: openspec
archived-with: 2026-06-25-replay-storage-sqlite
status: final
---

# Technical Design: replay-storage-sqlite

## 1. Context

- **上游**：#1 `agent-replay-data-standard`（已归档）定义数据契约与 JSON Schema；#2 `claude-code-event-collector`（已归档）产出 `./replay-sessions/<sessionId>.agent-replay.json` 文件。
- **本 change**：建立 SQLite 时序存储，让 #2 产出的文档可被按 session、时间范围、事件类型查询。
- **下游**：#4 `replay-viewer-web` 将消费本 change 的查询 API 渲染 Web UI。
- **PRD 定位**：SQLite 是第一阶段存储（"Replay 本质是时序数据"），Postgres/ClickHouse 是后续阶段。

## 2. Goals / Non-Goals

**Goals**
- 定义 SQLite schema（session/event/action/decision 四表 + 外键 + 索引）
- 实现文档导入器（JSON → 关系行，幂等，事务，Result 模式）
- 实现查询 API（session 列表、事件树、时间范围、类型、outcome、子树、token 聚合）
- 支持 parent_event_id 邻接表树 + 递归 CTE 查询
- 支持 payload 双存储（JSON 列 + 索引列）

**Non-Goals**
- CLI 工具、文件监听服务（纯库 API）
- Postgres/ClickHouse 适配（v0.2+）
- UI（#4）、分析功能（#5）
- 多进程并发导入（v0.1 单进程）
- 数据迁移工具（v0.1 无历史数据，schema 用 `CREATE TABLE IF NOT EXISTS`）

## 3. Decisions

### 3.1 OpenSpec 已确认决策（6 项）

| # | 决策 | 选择 | 理由 |
|---|------|------|------|
| 1 | 驱动 | better-sqlite3（同步） | 单机批处理，同步 API 事务清晰、性能最优 |
| 2 | 嵌套树 | 邻接表（parent_event_id 自引用） | 深度 ≤4，递归 CTE 简单，SQLite 原生支持 |
| 3 | payload 存储 | 双存储（payload_json + 索引列） | 常用查询走索引，完整 payload 走 JSON 列 |
| 4 | 主键 | 复合 (session_id, event_id) | 事件 ID 会话内唯一，支持多 session 共存 |
| 5 | 幂等 | document_hash（SHA-256） | 防重复；同 session_id 不同内容报错 |
| 6 | 查询 API | 函数式封装，无 ORM | 查询场景有限，prepared statement 性能最优 |

### 3.2 Brainstorming 补充决策（5 项）

| # | 决策 | 选择 | 理由 |
|---|------|------|------|
| 7 | 导入触发 | 纯库 API，调用方触发 | #3 职责单一，无文件监听复杂度，#4 主动调用 |
| 8 | 连接生命周期 | #3 内部单例 | API 简洁（无需 db 参数），#4 进程内复用 |
| 9 | 测试策略 | 单元 :memory: + 集成临时文件 | 兼顾速度与真实度 |
| 10 | 错误类型 | Result 模式不抛异常 | 调用方不需 try/catch，#4 按 code 分支 |
| 11 | 查询返回类型 | 复用 #1 类型 + 扩展字段 | #4 直接用 #1 类型，避免重复定义 |

## 4. Module Structure

```
src/storage/sqlite/
├── connection.ts      # 单例 Database：openDatabase(path?), closeDatabase(), getDb()
├── schema.sql         # 四表 + 索引 + 外键
├── importer.ts        # importDocument, importBatch — Result 模式
├── query.ts           # listSessions, getSessionEvents, queryEvents*, getEventSubtree, getSessionTokenSummary
├── types.ts           # ImportResult, ImportBatchResult, SessionSummary, EventSubtreeResult, TokenSummary
└── index.ts           # 公共 API re-export
```

**依赖**：`better-sqlite3`、`@types/better-sqlite3`、#1 的 `src/validator`（ajv）、#1 的 `src/types.ts`（NormalizedEvent/SessionState）、#1 的 `schemas/agent-replay.schema.json`。

## 5. Data Flow

```
#2 emitter → ./replay-sessions/<sessionId>.agent-replay.json
                              │
                              ▼  调用方传入文件路径
                  importDocument(filePath)
                              │
        ┌─────────────────────┴─────────────────────┐
        │ 1. readFile + JSON.parse                   │
        │ 2. ajv 校验 agent-replay.schema.json       │ ── 失败 → { ok:false, code:'VALIDATION_ERROR' }
        │ 3. document_hash = sha256(canonical JSON)  │
        │ 4. 查 session 表 by id                     │ ── 存在+hash 同 → { ok:true, imported:false, skipped:true }
        │ 5. BEGIN 事务                              │ ── 存在+hash 异 → { ok:false, code:'HASH_MISMATCH' }
        │ 6. INSERT session (含 document_hash)       │
        │ 7. INSERT events (提取 payload_path/cmd/url)│
        │ 8. INSERT actions                          │
        │ 9. INSERT decisions                        │
        │ 10. COMMIT                                 │
        └─────────────────────┬─────────────────────┘
                              ▼
              { ok:true, imported:true, sessionId }
                              │
                              ▼  #4 viewer 调用
        listSessions() / getSessionEvents(sid) / getEventSubtree(sid, eid) / ...
                              │
                              ▼  返回 NormalizedEvent[] 等（payload/tokens 已 parse）
                        #4 渲染 UI
```

## 6. Key Implementation Details

### 6.1 连接管理（connection.ts）

- `openDatabase(path?)`：若已打开且路径相同则 no-op；否则关闭旧的再开新的。默认路径 `process.env.REPLAY_DB_PATH || './replay-db/replay.db'`。接受 `:memory:` 供测试用。
- 初始化：`PRAGMA foreign_keys = ON`，执行 `schema.sql`（`CREATE TABLE IF NOT EXISTS`）。
- `getDb()`：内部函数，未打开时抛 `DatabaseNotOpenError`（启动时调用方应先 openDatabase）。
- `closeDatabase()`：测试用；生产可不调（进程退出自动释放）。

### 6.2 Schema（schema.sql）

四张表：

- `session`：id PK, agent, agent_version, model, started_at, ended_at, goal, document_hash
- `event`：session_id FK, event_id, timestamp, type, outcome, parent_event_id, action_id, decision_id, payload_json, payload_path, payload_command, payload_url, tokens_json；复合 PK (session_id, event_id)
- `action`：session_id FK, action_id, type, decision_id；PK (session_id, action_id)
- `decision`：session_id FK, decision_id, chosen, rejected_json, rationale, timestamp；PK (session_id, decision_id)

五个索引：

- `idx_event_session_time` on event(session_id, timestamp)
- `idx_event_session_type` on event(session_id, type)
- `idx_event_parent` on event(session_id, parent_event_id)
- `idx_action_session` on action(session_id)
- `idx_decision_session` on decision(session_id)

### 6.3 Importer（importer.ts）

**Result 类型**：

```typescript
type ImportResult =
  | { ok: true; imported: boolean; sessionId: string; skipped?: boolean }
  | { ok: false; code: 'VALIDATION_ERROR' | 'HASH_MISMATCH' | 'IO_ERROR' | 'PARSE_ERROR'; message: string; details?: unknown };

type ImportBatchResult = {
  results: ImportResult[];
  summary: { success: number; skipped: number; failed: number };
};
```

**document_hash**：对文档做 canonical JSON（`JSON.stringify` with sorted keys）后 SHA-256，保证跨平台一致。

**payload 索引列提取规则**：

| event type | 提取列 | 来源 |
|------------|--------|------|
| read_file, edit_file | payload_path | payload.path |
| run_test | payload_command | payload.command |
| open_browser | payload_url | payload.url |
| call_api | payload_url | payload.endpoint |
| 其他（含 ext:*） | 全 null | — |

**事务**：`db.transaction(() => { INSERT session; INSERT events...; INSERT actions...; INSERT decisions...; })()`，任一 INSERT 失败自动回滚。

### 6.4 Query API（query.ts）

返回类型复用 #1 的 `NormalizedEvent`/`SessionState`；查询行生字段用扩展类型：

```typescript
type SessionSummary = SessionState & { event_count: number };
type EventSubtreeResult = { root: NormalizedEvent; descendants: NormalizedEvent[] };
type TokenSummary = {
  total_input: number; total_output: number;
  total_cache_read: number; total_cache_write: number;
  total_cost_usd: number;
};
```

查询时 `JSON.parse(payload_json)`、`JSON.parse(tokens_json)` 还原为对象。

**getEventSubtree 递归 CTE**：

```sql
WITH RECURSIVE subtree AS (
  SELECT * FROM event WHERE session_id = ? AND event_id = ?
  UNION ALL
  SELECT e.* FROM event e
  JOIN subtree s ON e.session_id = s.session_id AND e.parent_event_id = s.event_id
)
SELECT * FROM subtree ORDER BY timestamp;
```

**getSessionTokenSummary**：`SELECT SUM(...)` 聚合所有 llm_call 事件的 tokens（从 tokens_json 提取字段）。

## 7. Test Strategy

### 7.1 单元测试（`:memory:`，每例独立 open + afterEach close）

| # | 测试 | 验证 |
|---|------|------|
| 5.1 | schema 初始化 | 表/外键/索引存在，PRAGMA foreign_keys=ON |
| 5.2 | 导入合法文档 | session/event/action/decision 行数正确 |
| 5.3 | 导入非法文档 | schema 校验失败，DB 不变 |
| 5.4 | 幂等导入 | 二次导入 skipped:true，DB 不变 |
| 5.5 | hash 冲突 | 同 session_id 不同内容 → code:HASH_MISMATCH |
| 5.6 | 事务回滚 | 中途失败（非法 parent_event_id 触发 FK 错误）全回滚 |
| 5.7 | payload 索引列提取 | 每核心类型一例（read_file/edit_file/run_test/open_browser/call_api） |
| 5.8 | listSessions | event_count 计算正确，按 started_at 降序 |
| 5.9 | getSessionEvents | payload/tokens parse 正确，timestamp 升序 |
| 5.10 | getEventSubtree | 3 层嵌套，递归 CTE 返回全部后代 |
| 5.11 | getSessionTokenSummary | 5 个 llm_call 聚合，sum 正确 |

### 7.2 集成测试（临时文件库）

5.12 用 #2 已产出的真实文档（优先 `./replay-sessions/*.agent-replay.json`，或 #2 测试 fixture）导入并查询，验证端到端数据流。

### 7.3 Fixture 策略

优先复用 #2 的 `test/fixtures/hook-sequence/` 产出的文档；若 #2 测试不落盘真实文档，则在本 change 新建 `test/fixtures/storage/` 构造 1-2 个代表性文档（含嵌套事件、多种 payload 类型、llm_call token 数据）。

## 8. Risks & Mitigations

| 风险 | 缓解 |
|------|------|
| payload 索引列遗漏常用字段 | v0.1 仅 path/command/url 覆盖核心 6 类型；后续按 #4 查询需求扩展 |
| 递归 CTE 深树性能 | 实际深度 ≤4 可接受；v0.2 可加物化路径列 |
| 单例模式测试隔离 | afterEach 强制 closeDatabase()；每 describe 独立 :memory: |
| #2 文档字段变化 | importer 依赖 #1 schema 校验，schema 不通过直接拒绝 |
| document_hash canonical JSON 跨平台 | sorted-keys 序列化，保证一致 |
| 单例未初始化调用 query/import | 抛 DatabaseNotOpenError（唯一异常），调用方启动时调 openDatabase |

## 9. OpenSpec Delta Spec 关系

本设计完全在 delta spec 范围内，不修改 OpenSpec 已定义的 3 个 capability（replay-sqlite-schema / replay-document-importer / replay-query-api）。5 项 brainstorming 决策是对 delta spec 的实现层补充，不构成 spec patch。
