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

无迁移——新功能。首次运行创建 SQLite 文件与 schema。

## Open Questions

- **payload 索引列的完整清单**：v0.1 定 path/command/url，是否需要 query（search_code）、endpoint（call_api）？留给 build 阶段按 #4 查询需求确定
- **数据库文件位置配置**：默认 `./replay-db/replay.db`，是否需要支持环境变量/配置文件？倾向环境变量
- **事件时间索引**：除 (session_id, timestamp) 复合索引外，是否需要全局 timestamp 索引支持跨 session 时间查询？v0.1 暂不需要
