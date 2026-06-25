# Comet Design Handoff

- Change: replay-storage-sqlite
- Phase: design
- Mode: compact
- Context hash: 00a9fc31d87a51d8b5dfcac3cf0484a8b7e80fce47edb68b53125413c134bbda

Generated-by: comet-handoff.sh

OpenSpec remains the canonical capability spec. This handoff is a deterministic, source-traceable context pack, not an agent-authored summary.

## openspec/changes/replay-storage-sqlite/proposal.md

- Source: openspec/changes/replay-storage-sqlite/proposal.md
- Lines: 1-33
- SHA256: 14369746b49c1686c21b1ab4ae1135f89fc4132e5dcfc0967ca38dc3042c9191

```md
## Why

`agent-replay-data-standard`（#1）定义了数据契约，`claude-code-event-collector`（#2）能产出 `agent-replay.json` 文档，但文档是单文件、无索引、不可查询。要支持 Replay Viewer（#4）按 session、时间范围、事件类型浏览，需要时序存储。PRD 将 SQLite 列为第一阶段存储（"Replay 本质是时序数据"）。本 change 实现存储管线，让采集器产出的文档可被高效查询。

## What Changes

- 新增 SQLite schema：session、event、action、decision 四张主表，建立外键与索引
- 新增文档导入器：消费 `agent-replay.json` 文件，解析并写入 SQLite
- 新增 Normalizer 层：将 JSON 文档的嵌套结构展平为关系行，保留 parent_event_id 树形关系
- 新增跨 session 复合键：用 `(session_id, event_id)` 作为事件主键，支持多 session 共存
- 新增查询 API：按 session_id 查询完整事件树、按时间范围过滤、按事件类型统计、按 outcome 筛选
- 新增 payload 存储策略：JSON 列存储完整 payload，同时为常用字段（path、command、url）建索引列
- 新增导入幂等性：同一文档重复导入不产生重复数据

## Capabilities

### New Capabilities

- `replay-sqlite-schema`: SQLite 数据库 schema 定义，包含 session/event/action/decision 表、外键、索引、payload 存储策略
- `replay-document-importer`: 消费 agent-replay.json 文档，展平并写入 SQLite，支持幂等导入
- `replay-query-api`: 提供 session/event/action/decision 的查询接口（按 session、时间范围、类型、outcome）

### Modified Capabilities

（无——本 change 消费 #1 的契约，不修改其 spec）

## Impact

- **新增代码**：`src/storage/sqlite/` 目录（schema.sql、importer.ts、query.ts、connection.ts、index.ts）
- **依赖**：better-sqlite3（同步 SQLite 驱动，适合单机时序场景）；依赖 #1 的 JSON Schema 用于导入前校验
- **数据**：SQLite 文件默认存于 `./replay-db/replay.db`
- **后续 change 契约**：查询 API 是 #4（Replay Viewer）的数据源
- **风险**：嵌套树的 SQL 表达；payload 查询性能（JSON 列 vs 展开列）；并发导入（v0.1 单进程，低风险）
```

## openspec/changes/replay-storage-sqlite/design.md

- Source: openspec/changes/replay-storage-sqlite/design.md
- Lines: 1-88
- SHA256: 2fd2dedcef878a94a156f4928d60ac31135fb82e0035ffec88da1ab715dd41c2

[TRUNCATED]

```md
## Context

#1 定义数据契约，#2 产出 `agent-replay.json` 文件。本 change 建立时序存储，让文档可查询。PRD 明确第一阶段用 SQLite（时序数据，单机足够），Postgres/ClickHouse 是后续阶段。

当前状态：#1/#2 尚未进入 build，本 change 的导入器依赖 #1 的 schema 校验、#2 的真实文档做测试。实现顺序：#1 → #2 → #3。

## Goals / Non-Goals

**Goals:**
- 定义 SQLite schema（session/event/action/decision 表 + 索引）
- 实现文档导入器（JSON → 关系行，幂等）
- 实现查询 API（session、时间范围、类型、outcome）
- 支持 parent_event_id 树形关系的存储与查询
- 支持 payload 的 JSON 列存储 + 常用字段索引列

**Non-Goals:**
- Postgres/ClickHouse 适配（v0.2+）
- UI（#4）
- 分析功能（#5）
- 多进程并发导入（v0.1 单进程）
- 实时流式导入（批量文件导入即可）
- 数据迁移工具（v0.1 无历史数据）

## Decisions

### Decision 1: better-sqlite3 同步驱动

**选择**：使用 better-sqlite3（同步 API），而非 node-sqlite3（异步）。

**理由**：单机时序存储，导入与查询都是批处理/请求级，同步 API 代码简单、事务清晰。better-sqlite3 性能在同步驱动中最优。异步在 v0.1 单进程场景无收益。

**备选**：node-sqlite3（放弃，异步增加复杂度，无并发收益）。

### Decision 2: 邻接表表达嵌套树

**选择**：event 表设 `parent_event_id` 列（外键引用同表 event），用邻接表表达 parent_event_id 树。

**理由**：嵌套深度通常 ≤4 层，邻接表查询用递归 CTE 即可，简单且 SQLite 原生支持。物化路径（path 列如 `/evt_001/evt_003/`）查询快但写入维护成本高，v0.1 不需要。

**备选**：物化路径（放弃，过度优化）；嵌套集合模型（放弃，写入复杂）。

### Decision 3: payload 双存储（JSON 列 + 索引列）

**选择**：event 表有 `payload_json` 列（完整 JSON）+ 若干索引列（`payload_path`、`payload_command`、`payload_url`），从 payload 中提取常用字段。

**理由**：纯 JSON 列查询需 JSON 函数，性能差且 SQL 复杂；纯展开列无法覆盖所有类型 payload。双存储让常用查询走索引列，完整 payload 走 JSON 列。提取逻辑在导入时完成。

**备选**：A. 纯 JSON 列（放弃，查询慢）；B. 每类型一张表（放弃，表爆炸，跨类型查询难）。

### Decision 4: 复合主键 (session_id, event_id)

**选择**：event 表主键为 `(session_id, event_id)`，session_id 外键引用 session 表。

**理由**：#1 决策事件 ID 会话内唯一，复合键直接对应。支持多 session 共存，跨 session 查询用 session_id 过滤。

### Decision 5: 幂等导入用文档 hash

**选择**：session 表存 `document_hash` 列（文档内容 SHA-256）。导入时先算 hash，若 session 已存在且 hash 匹配则跳过；hash 不匹配则报错（同 session_id 不同内容）。

**理由**：防止重复导入产生重复事件；同 session_id 不同内容是异常，应报错而非静默覆盖。

**备选**：覆盖式导入（放弃，丢失历史；v0.1 不需要更新语义）。

### Decision 6: 查询 API 用函数式封装而非 ORM

**选择**：查询 API 用 TypeScript 函数封装 prepared statement，返回类型化对象。不引入 ORM。

**理由**：查询场景有限（session 列表、事件树、时间范围、类型统计），prepared statement 性能最优，类型安全由 TS 手写。ORM 增加依赖与抽象成本。

**备选**：Drizzle/Prisma（放弃，v0.1 场景不需要）。

## Risks / Trade-offs

- **[Risk] payload 索引列遗漏常用字段** → Mitigation: v0.1 仅索引 path/command/url（覆盖 read_file/edit_file/search_code/run_test/open_browser/call_api 的主字段）；后续按查询需求扩展
- **[Risk] 递归 CTE 查询深树性能** → Mitigation: 实际深度 ≤4，性能可接受；若需优化可加物化路径列
- **[Risk] 同 session_id 不同内容报错可能误伤** → Mitigation: 报错信息明确，用户可删旧 session 重导
- **[Trade-off] 同步驱动限制了并发** → 接受：v0.1 单进程批处理
- **[Trade-off] 无 ORM 手写类型** → 接受：查询场景有限，手写可控

## Migration Plan
```

Full source: openspec/changes/replay-storage-sqlite/design.md

## openspec/changes/replay-storage-sqlite/tasks.md

- Source: openspec/changes/replay-storage-sqlite/tasks.md
- Lines: 1-55
- SHA256: 16e64ba29592c2f6912247d0f9045dd9a3a4b22ea40d8519515873b09bc660fc

```md
## 1. 项目脚手架

- [ ] 1.1 创建 `src/storage/sqlite/` 目录结构
- [ ] 1.2 添加依赖：better-sqlite3、@types/better-sqlite3
- [ ] 1.3 配置数据库文件路径（默认 `./replay-db/replay.db`，支持环境变量 `REPLAY_DB_PATH`）

## 2. Schema 实现

- [ ] 2.1 创建 `src/storage/sqlite/schema.sql`：session/event/action/decision 四张表定义
- [ ] 2.2 定义复合主键：event (session_id, event_id)、action (session_id, action_id)、decision (session_id, decision_id)
- [ ] 2.3 添加外键约束：event.session_id → session.id；event.parent_event_id → event.event_id（同 session）
- [ ] 2.4 创建索引：idx_event_session_time、idx_event_session_type、idx_event_parent、idx_action_session、idx_decision_session
- [ ] 2.5 实现 connection.ts：打开数据库、启用 `PRAGMA foreign_keys = ON`、执行 schema.sql 初始化

## 3. Importer 实现

- [ ] 3.1 实现文档校验：导入前用 ajv 校验 `schemas/agent-replay.schema.json`（依赖 #1 落地）
- [ ] 3.2 实现 document_hash 计算（canonical JSON 的 SHA-256）
- [ ] 3.3 实现幂等检查：同 session.id + 同 hash → 跳过；同 session.id + 不同 hash → 报错
- [ ] 3.4 实现 session 行插入
- [ ] 3.5 实现 event 行插入：payload_json + 提取 payload_path/command/url 索引列
- [ ] 3.6 实现 action 行插入
- [ ] 3.7 实现 decision 行插入
- [ ] 3.8 实现事务封装：单文档导入全部在一个事务，失败回滚
- [ ] 3.9 实现批量文件导入：多文件独立导入，汇总成功/失败

## 4. Query API 实现

- [ ] 4.1 实现 `listSessions()`：返回 session 摘要含 event_count，按 started_at 降序
- [ ] 4.2 实现 `getSessionEvents(sessionId)`：返回完整事件列表（含解析 payload/tokens），按 timestamp 升序
- [ ] 4.3 实现 `queryEventsByTimeRange(sessionId, from, to)`：用 idx_event_session_time
- [ ] 4.4 实现 `queryEventsByType(sessionId, types[])`：用 idx_event_session_type
- [ ] 4.5 实现 `queryEventsByOutcome(sessionId, outcomes[])`
- [ ] 4.6 实现 `getEventSubtree(sessionId, eventId)`：递归 CTE 遍历 parent_event_id
- [ ] 4.7 实现 `getSessionTokenSummary(sessionId)`：聚合 llm_call 事件的 tokens

## 5. 测试

- [ ] 5.1 单元测试：schema 初始化（表存在、外键启用、索引存在）
- [ ] 5.2 单元测试：导入合法文档（session/event/action/decision 行数正确）
- [ ] 5.3 单元测试：导入非法文档（schema 校验失败，数据库不变）
- [ ] 5.4 单元测试：幂等导入（同文档二次导入跳过）
- [ ] 5.5 单元测试：hash 冲突（同 session_id 不同内容报错）
- [ ] 5.6 单元测试：事务回滚（插入中途失败，全部回滚）
- [ ] 5.7 单元测试：payload 索引列提取（每种核心类型一个用例）
- [ ] 5.8 单元测试：listSessions（含 event_count 计算）
- [ ] 5.9 单元测试：getSessionEvents（完整 payload 解析）
- [ ] 5.10 单元测试：getEventSubtree（递归 CTE，3 层嵌套）
- [ ] 5.11 单元测试：getSessionTokenSummary（5 个 llm_call 聚合）
- [ ] 5.12 集成测试：用 #2 产出的真实文档导入并查询

## 6. 收尾

- [ ] 6.1 运行 `openspec validate replay-storage-sqlite` 通过
- [ ] 6.2 git commit：`feat(storage): SQLite schema, importer, and query API`
```

## openspec/changes/replay-storage-sqlite/specs/replay-document-importer/spec.md

- Source: openspec/changes/replay-storage-sqlite/specs/replay-document-importer/spec.md
- Lines: 1-70
- SHA256: 87fa8b550ad812e9348fa2bd46c7d8bcbf3c087a416fc0e50829d8d3dffdfc44

```md
## ADDED Requirements

### Requirement: Document import with schema validation

The importer SHALL validate each `agent-replay.json` document against `schemas/agent-replay.schema.json` before importing. Documents failing validation SHALL be rejected with all errors reported; no partial import SHALL occur.

#### Scenario: Valid document imported
- **WHEN** a document passes schema validation
- **THEN** the importer SHALL insert the session, events, actions, and decisions into the database within a single transaction

#### Scenario: Invalid document rejected
- **WHEN** a document fails schema validation
- **THEN** the importer SHALL NOT modify the database
- **AND** SHALL report all validation errors to the caller

### Requirement: Idempotent import via document hash

The importer SHALL compute a SHA-256 hash of the document's canonical JSON form. Before importing, the importer SHALL check if a session with the same `session.id` exists:
- If no existing session → import
- If existing session with same `document_hash` → skip (idempotent, no-op)
- If existing session with different `document_hash` → reject with a hash-mismatch error

#### Scenario: First import
- **WHEN** a document with session.id "s1" is imported and no session "s1" exists
- **THEN** the importer SHALL insert the session and all events

#### Scenario: Duplicate import skipped
- **WHEN** the same document is imported again
- **THEN** the importer SHALL detect the matching document_hash
- **AND** SHALL skip without modifying the database
- **AND** SHALL report a no-op result to the caller

#### Scenario: Conflicting content rejected
- **WHEN** a document with session.id "s1" but different content is imported
- **THEN** the importer SHALL reject with a hash-mismatch error
- **AND** SHALL NOT modify the existing session

### Requirement: Transactional import

The importer SHALL perform all inserts for a single document within one SQLite transaction. If any insert fails (e.g., foreign key violation, unique constraint), the entire import SHALL roll back, leaving the database unchanged.

#### Scenario: Partial failure rolls back
- **WHEN** an event insert fails midway through a document import
- **THEN** the transaction SHALL roll back
- **AND** no session, events, actions, or decisions from that document SHALL persist

### Requirement: Payload extraction during import

During event row insertion, the importer SHALL extract index columns from the payload per the payload-dual-storage requirement:
- For read_file/edit_file → set payload_path from payload.path
- For run_test → set payload_command from payload.command
- For open_browser → set payload_url from payload.url
- For call_api → set payload_url from payload.endpoint
- For other types → leave extracted columns null

#### Scenario: Extraction populates index columns
- **WHEN** an edit_file event with payload `{ path: "/a.ts", diff: "..." }` is imported
- **THEN** the event row SHALL have payload_path = "/a.ts"
- **AND** payload_json SHALL contain the full payload

### Requirement: Batch file import

The importer SHALL support importing multiple `agent-replay.json` files in a single invocation. Each file SHALL be imported independently; a failure in one file SHALL NOT prevent subsequent files from being attempted. A summary of successes and failures SHALL be reported.

#### Scenario: Batch with one invalid file
- **WHEN** a batch import receives 3 files and the second fails validation
- **THEN** file 1 SHALL be imported successfully
- **AND** file 2 SHALL be rejected with errors
- **AND** file 3 SHALL be imported successfully
- **AND** the summary SHALL report 2 successes and 1 failure
```

## openspec/changes/replay-storage-sqlite/specs/replay-query-api/spec.md

- Source: openspec/changes/replay-storage-sqlite/specs/replay-query-api/spec.md
- Lines: 1-82
- SHA256: 266f7b4d356a8adc9f188a98b014aa661a7f75f50e04ef8fed3047d1a7b54b49

[TRUNCATED]

```md
## ADDED Requirements

### Requirement: List sessions query

The query API SHALL provide a `listSessions()` function returning all sessions ordered by `started_at` descending. Each result SHALL include session id, agent, model, started_at, ended_at, goal, and event_count.

#### Scenario: List all sessions
- **WHEN** `listSessions()` is called on a database with 3 sessions
- **THEN** the result SHALL contain 3 session summaries
- **AND** sessions SHALL be ordered by started_at descending
- **AND** each summary SHALL include event_count computed from the event table

### Requirement: Get session event tree

The query API SHALL provide `getSessionEvents(sessionId)` returning all events for a session, ordered by timestamp ascending. Each event SHALL include all envelope fields, the full payload (parsed from payload_json), tokens (parsed from tokens_json), and parent_event_id for tree reconstruction.

#### Scenario: Full event tree retrieved
- **WHEN** `getSessionEvents("s1")` is called for a session with 50 events
- **THEN** the result SHALL contain 50 event objects in timestamp order
- **AND** each event SHALL include the parsed payload object
- **AND** parent_event_id SHALL be present for nested events

#### Scenario: Non-existent session
- **WHEN** `getSessionEvents("nonexistent")` is called
- **THEN** the result SHALL be an empty array
- **AND** no error SHALL be thrown

### Requirement: Time-range query

The query API SHALL provide `queryEventsByTimeRange(sessionId, fromTimestamp, toTimestamp)` returning events within the inclusive time range, ordered by timestamp.

#### Scenario: Time-range filter
- **WHEN** `queryEventsByTimeRange("s1", "2026-06-24T10:00:00Z", "2026-06-24T11:00:00Z")` is called
- **THEN** the result SHALL contain only events with timestamp between from and to (inclusive)
- **AND** SHALL use idx_event_session_time

### Requirement: Event type filter query

The query API SHALL provide `queryEventsByType(sessionId, types[])` returning events whose `type` matches any of the provided types.

#### Scenario: Filter by core types
- **WHEN** `queryEventsByType("s1", ["read_file", "edit_file"])` is called
- **THEN** the result SHALL contain only events of type read_file or edit_file
- **AND** SHALL use idx_event_session_type

#### Scenario: Filter by extension type
- **WHEN** `queryEventsByType("s1", ["ext:claude-code:plan-tool"])` is called
- **THEN** the result SHALL contain matching extension events

### Requirement: Outcome filter query

The query API SHALL provide `queryEventsByOutcome(sessionId, outcomes[])` returning events whose `outcome` matches any of the provided outcomes (`success`, `failure`, `cancelled`).

#### Scenario: Filter failures
- **WHEN** `queryEventsByOutcome("s1", ["failure", "cancelled"])` is called
- **THEN** the result SHALL contain only failed or cancelled events

### Requirement: Nested tree traversal

The query API SHALL provide `getEventSubtree(sessionId, eventId)` returning the specified event and all its descendants (transitively, via parent_event_id), using a recursive CTE.

#### Scenario: Subtree retrieval
- **WHEN** `getEventSubtree("s1", "evt_0001")` is called and evt_0001 has 3 levels of nested children
- **THEN** the result SHALL contain evt_0001 and all transitive descendants
- **AND** each descendant's parent_event_id SHALL reference an event within the returned set

#### Scenario: Leaf event subtree
- **WHEN** `getEventSubtree("s1", "evt_0099")` is called and evt_0099 has no children
- **THEN** the result SHALL contain only evt_0099

### Requirement: Token aggregation query

The query API SHALL provide `getSessionTokenSummary(sessionId)` returning aggregated token usage for a session: total input, total output, total cache_read, total cache_write, total cost_usd, computed by summing across all llm_call events.

#### Scenario: Token summary
- **WHEN** `getSessionTokenSummary("s1")` is called for a session with 5 llm_call events
- **THEN** the result SHALL include summed totals across all 5 events
- **AND** cost_usd total SHALL be the sum of per-call costs

#### Scenario: Session with no llm_call events
```

Full source: openspec/changes/replay-storage-sqlite/specs/replay-query-api/spec.md

## openspec/changes/replay-storage-sqlite/specs/replay-sqlite-schema/spec.md

- Source: openspec/changes/replay-storage-sqlite/specs/replay-sqlite-schema/spec.md
- Lines: 1-62
- SHA256: 4597952b507cee80368244e59eb658f6f40e0997890e9c1c509969c8accf8784

```md
## ADDED Requirements

### Requirement: Database schema definition

The storage layer SHALL define a SQLite schema with four primary tables:
- `session`: id (PK), agent, agent_version, model, started_at, ended_at, goal, document_hash
- `event`: session_id (FK), event_id, timestamp, type, outcome, parent_event_id, action_id, decision_id, payload_json, payload_path, payload_command, payload_url, tokens_json; composite PK (session_id, event_id)
- `action`: session_id (FK), action_id, type, decision_id; PK (session_id, action_id)
- `decision`: session_id (FK), decision_id, chosen, rejected_json, rationale, timestamp; PK (session_id, decision_id)

#### Scenario: Schema creation
- **WHEN** the storage layer initializes a new database file
- **THEN** all four tables SHALL be created with the specified columns and primary keys
- **AND** foreign keys SHALL reference session.id

### Requirement: Indexes for query performance

The schema SHALL define the following indexes:
- `idx_event_session_time` on event(session_id, timestamp) — time-range queries within a session
- `idx_event_session_type` on event(session_id, type) — type filtering within a session
- `idx_event_parent` on event(session_id, parent_event_id) — nested tree traversal
- `idx_action_session` on action(session_id)
- `idx_decision_session` on decision(session_id)

#### Scenario: Time-range query uses index
- **WHEN** a query filters events by session_id and timestamp range
- **THEN** the query SHALL use idx_event_session_time
- **AND** SHALL NOT require a full table scan

### Requirement: Foreign key enforcement

The schema SHALL enable SQLite foreign key enforcement (`PRAGMA foreign_keys = ON`). Event rows SHALL reference valid session ids; action/decision rows SHALL reference valid session ids; event.parent_event_id SHALL reference a valid event in the same session or be null.

#### Scenario: Orphan event rejected
- **WHEN** an event row is inserted with a session_id not in the session table
- **THEN** the insert SHALL fail with a foreign key constraint error

#### Scenario: Self-referential parent within session
- **WHEN** an event's parent_event_id references another event in the same session
- **THEN** the insert SHALL succeed
- **AND** the parent event SHALL exist in the same session

### Requirement: Payload dual storage

Event rows SHALL store payload in two forms:
- `payload_json` (TEXT, required) — the complete payload object as JSON
- `payload_path`, `payload_command`, `payload_url` (TEXT, optional) — extracted index columns populated from the payload based on event type:
  - read_file, edit_file → payload_path = payload.path
  - run_test → payload_command = payload.command
  - open_browser → payload_url = payload.url
  - call_api → payload_url = payload.endpoint
  - other types → extracted columns null

#### Scenario: read_file payload extracted
- **WHEN** an event of type read_file has payload `{ path: "/a.ts" }`
- **THEN** payload_json SHALL be `'{"path":"/a.ts"}'`
- **AND** payload_path SHALL be `/a.ts`

#### Scenario: Extension event payload not extracted
- **WHEN** an event of type `ext:claude-code:plan-tool` has a freeform payload
- **THEN** payload_json SHALL contain the full payload
- **AND** payload_path, payload_command, payload_url SHALL be null
```

