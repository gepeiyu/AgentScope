## 1. 项目脚手架

- [x] 1.1 创建 `src/storage/sqlite/` 目录结构
- [x] 1.2 添加依赖：better-sqlite3、@types/better-sqlite3
- [x] 1.3 配置数据库文件路径（默认 `./replay-db/replay.db`，支持环境变量 `REPLAY_DB_PATH`）

## 2. Schema 实现

- [x] 2.1 创建 `src/storage/sqlite/schema.sql`：session/event/action/decision 四张表定义
- [x] 2.2 定义复合主键：event (session_id, event_id)、action (session_id, action_id)、decision (session_id, decision_id)
- [x] 2.3 添加外键约束：event.session_id → session.id；event.parent_event_id → event.event_id（同 session）
- [x] 2.4 创建索引：idx_event_session_time、idx_event_session_type、idx_event_parent、idx_action_session、idx_decision_session
- [x] 2.5 实现 connection.ts：打开数据库、启用 `PRAGMA foreign_keys = ON`、执行 schema.sql 初始化

## 3. Importer 实现

- [x] 3.1 实现文档校验：导入前用 ajv 校验 `schemas/agent-replay.schema.json`（依赖 #1 落地）
- [x] 3.2 实现 document_hash 计算（canonical JSON 的 SHA-256）
- [x] 3.3 实现幂等检查：同 session.id + 同 hash → 跳过；同 session.id + 不同 hash → 报错
- [x] 3.4 实现 session 行插入
- [x] 3.5 实现 event 行插入：payload_json + 提取 payload_path/command/url 索引列
- [x] 3.6 实现 action 行插入
- [x] 3.7 实现 decision 行插入
- [x] 3.8 实现事务封装：单文档导入全部在一个事务，失败回滚
- [x] 3.9 实现批量文件导入：多文件独立导入，汇总成功/失败

## 4. Query API 实现

- [ ] 4.1 实现 `listSessions()`：返回 session 摘要含 event_count，按 started_at 降序
- [ ] 4.2 实现 `getSessionEvents(sessionId)`：返回完整事件列表（含解析 payload/tokens），按 timestamp 升序
- [ ] 4.3 实现 `queryEventsByTimeRange(sessionId, from, to)`：用 idx_event_session_time
- [ ] 4.4 实现 `queryEventsByType(sessionId, types[])`：用 idx_event_session_type
- [ ] 4.5 实现 `queryEventsByOutcome(sessionId, outcomes[])`
- [ ] 4.6 实现 `getEventSubtree(sessionId, eventId)`：递归 CTE 遍历 parent_event_id
- [ ] 4.7 实现 `getSessionTokenSummary(sessionId)`：聚合 llm_call 事件的 tokens

## 5. 测试

- [x] 5.1 单元测试：schema 初始化（表存在、外键启用、索引存在）
- [x] 5.2 单元测试：导入合法文档（session/event/action/decision 行数正确）
- [x] 5.3 单元测试：导入非法文档（schema 校验失败，数据库不变）
- [x] 5.4 单元测试：幂等导入（同文档二次导入跳过）
- [x] 5.5 单元测试：hash 冲突（同 session_id 不同内容报错）
- [x] 5.6 单元测试：事务回滚（插入中途失败，全部回滚）
- [x] 5.7 单元测试：payload 索引列提取（每种核心类型一个用例）
- [ ] 5.8 单元测试：listSessions（含 event_count 计算）
- [ ] 5.9 单元测试：getSessionEvents（完整 payload 解析）
- [ ] 5.10 单元测试：getEventSubtree（递归 CTE，3 层嵌套）
- [ ] 5.11 单元测试：getSessionTokenSummary（5 个 llm_call 聚合）
- [ ] 5.12 集成测试：用 #2 产出的真实文档导入并查询

## 6. 收尾

- [ ] 6.1 运行 `openspec validate replay-storage-sqlite` 通过
- [ ] 6.2 git commit：`feat(storage): SQLite schema, importer, and query API`
