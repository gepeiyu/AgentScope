# Brainstorm Summary

- Change: replay-storage-sqlite
- Date: 2026-06-25

## 确认的技术方案

基于 OpenSpec 6 项决策 + 5 项 brainstorming 补充决策，已写入 Design Doc `docs/superpowers/specs/2026-06-25-replay-storage-sqlite-design.md`。

模块结构：`src/storage/sqlite/` 下 connection.ts / schema.sql / importer.ts / query.ts / types.ts / index.ts。数据流：#2 文件 → importDocument → 单例 DB → query API → #4 viewer。

## 已确认事实

- **导入触发方式**：纯库 API，由调用方触发。不提供 CLI，不做文件监听。
- **连接生命周期**：#3 内部单例。openDatabase(path?) / closeDatabase() / getDb()。
- **测试策略**：单元 :memory: + 集成临时文件。单例模式下每例 afterEach closeDatabase()。
- **错误类型设计**：Result 模式不抛异常。ImportResult 联合类型，code 区分 VALIDATION_ERROR/HASH_MISMATCH/IO_ERROR/PARSE_ERROR。
- **查询返回类型**：复用 #1 NormalizedEvent/SessionState + 扩展类型（SessionSummary/EventSubtreeResult/TokenSummary）。
- **OpenSpec 6 决策**：better-sqlite3 同步 / 邻接表树 / payload 双存储 / 复合 PK / document_hash 幂等 / 函数式查询 API。

## 关键取舍与风险

- payload 索引列仅 path/command/url，覆盖核心 6 类型；后续按 #4 需求扩展
- 递归 CTE 深树性能：实际 ≤4 层可接受
- 单例测试隔离：afterEach 强制 closeDatabase()
- document_hash canonical JSON：sorted-keys 序列化保证跨平台一致
- DatabaseNotOpenError 是唯一异常（启动时未 openDatabase）

## 测试策略

- 单元测试 5.1-5.11 用 :memory:，每例独立 open + afterEach close
- 集成测试 5.12 用临时文件库 + #2 真实文档
- Fixture：优先复用 #2 test/fixtures/hook-sequence/，否则新建 test/fixtures/storage/

## Spec Patch

无。5 项 brainstorming 决策是对 delta spec 的实现层补充，不修改 OpenSpec 3 个 capability 的需求与验收场景。
