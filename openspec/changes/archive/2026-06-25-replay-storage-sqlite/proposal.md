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
