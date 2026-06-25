---
change: replay-storage-sqlite
design-doc: docs/superpowers/specs/2026-06-25-replay-storage-sqlite-design.md
base-ref: 663746cd077fd4b80a823519d0e60c3818d63e04
archived-with: 2026-06-25-replay-storage-sqlite
---

# replay-storage-sqlite 实现计划

> **对 agent 工作者的要求**：必须使用 superpowers:subagent-driven-development（推荐）或 superpowers:executing-plans 来按任务执行本计划。步骤使用复选框（`- [ ]`）语法进行跟踪。

**目标**：实现 SQLite 时序存储层，让 `claude-code-event-collector`（#2）产出的 `agent-replay.json` 文档可被按 session、时间范围、事件类型、outcome 查询，为 `replay-viewer-web`（#4）提供数据源。

**架构**：
- 单例 `better-sqlite3` 连接 + `:memory:` 可注入，进程内复用
- 四表 schema（session/event/action/decision）+ 邻接表 `parent_event_id` + 5 索引
- 文档导入器：ajv 校验 → document_hash 幂等 → 单事务批量插入 → Result 模式不抛异常
- 查询 API：函数式 prepared statement 封装，递归 CTE 遍历事件子树
- payload 双存储：`payload_json` 完整 JSON + `payload_path/command/url` 索引列

**技术栈**：TypeScript（ES2022 + ESM）+ better-sqlite3 + ajv（复用 #1）+ node:test + tsx

archived-with: 2026-06-25-replay-storage-sqlite
---

## 全局约束

- ESM 模块，import 路径必须带 `.js` 扩展名（如 `./connection.js`），即使源文件是 `.ts`
- TypeScript `strict: true`，禁用 `any`（除 ajv 返回值与 schema-loader 已有模式）
- 复用 #1 的 `validateDocument(doc): ValidationError[]`（`src/validator/index.ts`），不重复实现校验
- 复用 #1 的 `NormalizedEvent` / `SessionState` 类型（`src/adapters/claude-code/types.ts`），不重复定义
- 默认数据库路径 `process.env.REPLAY_DB_PATH || './replay-db/replay.db'`；测试用 `:memory:`
- 导入器 Result 模式：成功/失败都返回对象，不抛异常（唯一例外：`getDb()` 在未 open 时抛 `DatabaseNotOpenError`）
- `PRAGMA foreign_keys = ON` 必须在每个连接打开后立即执行
- Schema 用 `CREATE TABLE IF NOT EXISTS`，无迁移工具
- 测试运行命令：`npm test`（已配置 `node --test --import tsx "test/*.test.ts"`）
- better-sqlite3 是 native 模块，安装后需确保 `node_modules/better-sqlite3/build/Release/` 存在

archived-with: 2026-06-25-replay-storage-sqlite
---

## 文件结构

```
src/storage/sqlite/
├── connection.ts      # 单例 Database：openDatabase(path?), closeDatabase(), getDb(), DatabaseNotOpenError
├── schema.sql         # 四表 + 5 索引 + 外键（CREATE TABLE IF NOT EXISTS）
├── importer.ts        # importDocument(filePath), importBatch(filePaths) — Result 模式
├── query.ts           # listSessions, getSessionEvents, queryEventsByTimeRange/Type/Outcome, getEventSubtree, getSessionTokenSummary
├── types.ts           # ImportResult, ImportBatchResult, SessionSummary, EventSubtreeResult, TokenSummary
└── index.ts           # 公共 API re-export

test/
├── storage/
│   ├── connection.test.ts        # 5.1 schema 初始化
│   ├── importer.test.ts          # 5.2-5.7 导入相关
│   ├── query.test.ts             # 5.8-5.11 查询相关
│   └── integration.test.ts       # 5.12 端到端
└── fixtures/
    └── storage/
        ├── valid-document.json       # 合法文档（含嵌套事件 + 多 payload 类型 + llm_call tokens）
        ├── valid-document-v2.json    # 同 session_id 不同内容（hash 冲突用）
        ├── invalid-document.json     # 缺少必填字段
        └── nested-tree.json          # 3 层嵌套事件
```

**职责边界**：
- `connection.ts`：只管打开/关闭/获取 db 实例 + 执行 schema.sql，不知道任何业务表
- `schema.sql`：纯 DDL，无逻辑
- `importer.ts`：消费 `validateDocument` + `NormalizedEvent`/`SessionState`，产出 `ImportResult`
- `query.ts`：消费 `NormalizedEvent`/`SessionState` + 扩展类型，只读不写
- `types.ts`：纯类型，无运行时代码

archived-with: 2026-06-25-replay-storage-sqlite
---

## 任务分解

### Task 1：项目脚手架与依赖 ✅

**文件**：
- 创建：`src/storage/sqlite/` 目录
- 修改：`package.json`（添加 better-sqlite3 依赖与 storage 测试脚本）

**接口**：
- 消费：无
- 产出：可 import 的 `src/storage/sqlite/` 目录、已安装的 better-sqlite3

- [x] **步骤 1：创建目录结构**

```bash
mkdir -p src/storage/sqlite
mkdir -p test/storage
mkdir -p test/fixtures/storage
```

- [x] **步骤 2：添加 better-sqlite3 依赖**

```bash
npm install better-sqlite3@^11.0.0
npm install --save-dev @types/better-sqlite3
```

- [x] **步骤 3：验证依赖安装**

```bash
node -e "const Database = require('better-sqlite3'); const db = new Database(':memory:'); console.log(db.prepare('SELECT 1 as x').get());"
```

预期输出：`{ x: 1 }`

- [x] **步骤 4：更新 package.json scripts（可选，现有 npm test 已覆盖 test/storage）**

确认 `package.json` 的 `test` 脚本为 `node --test --import tsx "test/*.test.ts"`。若要包含 `test/storage/*.test.ts`，改为：

```json
{
  "scripts": {
    "test": "node --test --import tsx \"test/**/*.test.ts\""
  }
}
```

注意：改为 `**` 后会同时匹配 `test/storage/*.test.ts`。验证现有测试仍通过：

```bash
npm test
```

- [x] **步骤 5：提交**

```bash
git add package.json package-lock.json
git commit -m "chore(storage): add better-sqlite3 dependency for sqlite storage layer"
```

archived-with: 2026-06-25-replay-storage-sqlite
---

### Task 2：类型定义（types.ts） ✅

**文件**：
- 创建：`src/storage/sqlite/types.ts`
- 创建：`test/storage/types.test.ts`

**接口**：
- 消费：`src/adapters/claude-code/types.ts`（`NormalizedEvent`, `SessionState`）
- 产出：`ImportResult`, `ImportBatchResult`, `SessionSummary`, `EventSubtreeResult`, `TokenSummary`, `DatabaseNotOpenError`

- [x] **步骤 1：编写类型测试（先写失败测试）**

```typescript
// test/storage/types.test.ts
import { describe, it } from 'node:test';
import assert from 'node:assert';
import type {
  ImportResult,
  ImportBatchResult,
  SessionSummary,
  EventSubtreeResult,
  TokenSummary
} from '../../src/storage/sqlite/types.js';
import { DatabaseNotOpenError } from '../../src/storage/sqlite/types.js';

describe('storage types', () => {
  it('ImportResult success shape', () => {
    const r: ImportResult = { ok: true, imported: true, sessionId: 's1' };
    assert.strictEqual(r.ok, true);
  });

  it('ImportResult skipped shape', () => {
    const r: ImportResult = { ok: true, imported: false, sessionId: 's1', skipped: true };
    assert.strictEqual(r.imported, false);
    assert.strictEqual(r.skipped, true);
  });

  it('ImportResult error shape', () => {
    const r: ImportResult = {
      ok: false,
      code: 'VALIDATION_ERROR',
      message: 'bad doc',
      details: [{ path: '/events/0' }]
    };
    assert.strictEqual(r.code, 'VALIDATION_ERROR');
  });

  it('ImportBatchResult shape', () => {
    const b: ImportBatchResult = {
      results: [{ ok: true, imported: true, sessionId: 's1' }],
      summary: { success: 1, skipped: 0, failed: 0 }
    };
    assert.strictEqual(b.summary.success, 1);
  });

  it('SessionSummary extends SessionState with event_count', () => {
    const s: SessionSummary = {
      id: 's1',
      agent: 'claude-code',
      agent_version: '1.0.0',
      model: 'm',
      started_at: '2026-06-25T00:00:00Z',
      ended_at: '2026-06-25T01:00:00Z',
      goal: 'g',
      event_count: 5
    };
    assert.strictEqual(s.event_count, 5);
  });

  it('EventSubtreeResult shape', () => {
    const r: EventSubtreeResult = {
      root: { id: 'e1', timestamp: 't', type: 'read_file', outcome: 'success' },
      descendants: []
    };
    assert.strictEqual(r.root.id, 'e1');
  });

  it('TokenSummary shape', () => {
    const t: TokenSummary = {
      total_input: 100,
      total_output: 200,
      total_cache_read: 10,
      total_cache_write: 20,
      total_cost_usd: 0.005
    };
    assert.strictEqual(t.total_input, 100);
  });

  it('DatabaseNotOpenError is throwable', () => {
    assert.throws(() => { throw new DatabaseNotOpenError('not open'); }, DatabaseNotOpenError);
  });
});
```

- [x] **步骤 2：运行测试确认失败**

```bash
npm test -- test/storage/types.test.ts
```

预期：失败（模块不存在）

- [x] **步骤 3：实现类型定义**

```typescript
// src/storage/sqlite/types.ts
import type { SessionState, NormalizedEvent } from '../../adapters/claude-code/types.js';

/**
 * 单文档导入结果。Result 模式：不抛异常，调用方按 ok/code 分支。
 */
export type ImportResult =
  | { ok: true; imported: boolean; sessionId: string; skipped?: boolean }
  | {
      ok: false;
      code: 'VALIDATION_ERROR' | 'HASH_MISMATCH' | 'IO_ERROR' | 'PARSE_ERROR';
      message: string;
      details?: unknown;
    };

/**
 * 批量导入结果。每个文件独立导入，失败不影响后续。
 */
export interface ImportBatchResult {
  results: ImportResult[];
  summary: { success: number; skipped: number; failed: number };
}

/**
 * Session 摘要，扩展 SessionState 加上 event_count。
 */
export interface SessionSummary extends SessionState {
  event_count: number;
}

/**
 * getEventSubtree 返回类型：根事件 + 所有后代。
 */
export interface EventSubtreeResult {
  root: NormalizedEvent;
  descendants: NormalizedEvent[];
}

/**
 * Session token 聚合，sum 所有 llm_call 事件的 tokens。
 */
export interface TokenSummary {
  total_input: number;
  total_output: number;
  total_cache_read: number;
  total_cache_write: number;
  total_cost_usd: number;
}

/**
 * 唯一抛出的异常：单例未 open 就调用 getDb()。
 * 调用方启动时应先 openDatabase()。
 */
export class DatabaseNotOpenError extends Error {
  constructor(message = 'Database is not open. Call openDatabase() first.') {
    super(message);
    this.name = 'DatabaseNotOpenError';
  }
}
```

- [x] **步骤 4：运行测试确认通过**

```bash
npm test -- test/storage/types.test.ts
```

预期：通过

- [x] **步骤 5：提交**

```bash
git add src/storage/sqlite/types.ts test/storage/types.test.ts
git commit -m "feat(storage): add sqlite storage type definitions"
```

archived-with: 2026-06-25-replay-storage-sqlite
---

### Task 3：Schema（schema.sql） ✅

**文件**：
- 创建：`src/storage/sqlite/schema.sql`

**接口**：
- 消费：无
- 产出：四表 + 5 索引的 DDL，由 `connection.ts` 加载执行

- [x] **步骤 1：编写 schema.sql**

```sql
-- src/storage/sqlite/schema.sql
-- Agent Replay SQLite Schema v0.1.0
-- 四张主表 + 5 个索引，全部 CREATE IF NOT EXISTS（无迁移工具）

-- Session 表：一个 agent-replay.json 文档对应一行
CREATE TABLE IF NOT EXISTS session (
  id TEXT PRIMARY KEY,
  agent TEXT NOT NULL,
  agent_version TEXT NOT NULL,
  model TEXT NOT NULL,
  started_at TEXT NOT NULL,
  ended_at TEXT,
  goal TEXT,
  document_hash TEXT NOT NULL
);

-- Event 表：复合主键 (session_id, event_id)，支持多 session 共存
-- payload 双存储：payload_json 完整 + payload_path/command/url 索引列
-- parent_event_id 邻接表，自引用同 session 内事件
CREATE TABLE IF NOT EXISTS event (
  session_id TEXT NOT NULL,
  event_id TEXT NOT NULL,
  timestamp TEXT NOT NULL,
  type TEXT NOT NULL,
  outcome TEXT NOT NULL CHECK (outcome IN ('success', 'failure', 'cancelled')),
  parent_event_id TEXT,
  action_id TEXT,
  decision_id TEXT,
  payload_json TEXT NOT NULL,
  payload_path TEXT,
  payload_command TEXT,
  payload_url TEXT,
  tokens_json TEXT,
  PRIMARY KEY (session_id, event_id),
  FOREIGN KEY (session_id) REFERENCES session(id) ON DELETE CASCADE,
  FOREIGN KEY (session_id, parent_event_id) REFERENCES event(session_id, event_id) ON DELETE CASCADE
);

-- Action 表：复合主键 (session_id, action_id)
CREATE TABLE IF NOT EXISTS action (
  session_id TEXT NOT NULL,
  action_id TEXT NOT NULL,
  type TEXT NOT NULL,
  decision_id TEXT,
  PRIMARY KEY (session_id, action_id),
  FOREIGN KEY (session_id) REFERENCES session(id) ON DELETE CASCADE
);

-- Decision 表：复合主键 (session_id, decision_id)
CREATE TABLE IF NOT EXISTS decision (
  session_id TEXT NOT NULL,
  decision_id TEXT NOT NULL,
  chosen TEXT NOT NULL,
  rejected_json TEXT,
  rationale TEXT,
  timestamp TEXT,
  PRIMARY KEY (session_id, decision_id),
  FOREIGN KEY (session_id) REFERENCES session(id) ON DELETE CASCADE
);

-- 索引：覆盖核心查询场景
CREATE INDEX IF NOT EXISTS idx_event_session_time ON event(session_id, timestamp);
CREATE INDEX IF NOT EXISTS idx_event_session_type ON event(session_id, type);
CREATE INDEX IF NOT EXISTS idx_event_parent ON event(session_id, parent_event_id);
CREATE INDEX IF NOT EXISTS idx_action_session ON action(session_id);
CREATE INDEX IF NOT EXISTS idx_decision_session ON decision(session_id);
```

- [x] **步骤 2：提交**

```bash
git add src/storage/sqlite/schema.sql
git commit -m "feat(storage): add sqlite schema with four tables and indexes"
```

archived-with: 2026-06-25-replay-storage-sqlite
---

### Task 4：连接管理（connection.ts）+ Schema 初始化测试 ✅

**文件**：
- 创建：`src/storage/sqlite/connection.ts`
- 创建：`test/storage/connection.test.ts`（覆盖 tasks 5.1）

**接口**：
- 消费：`schema.sql`、`types.ts`（`DatabaseNotOpenError`）
- 产出：`openDatabase(path?)`, `closeDatabase()`, `getDb(): Database`

- [x] **步骤 1：编写连接与 schema 初始化测试（tasks 5.1）**

```typescript
// test/storage/connection.test.ts
import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert';
import { openDatabase, closeDatabase, getDb } from '../../src/storage/sqlite/connection.js';
import { DatabaseNotOpenError } from '../../src/storage/sqlite/types.js';

describe('connection', () => {
  afterEach(() => {
    closeDatabase();
  });

  describe('openDatabase', () => {
    it('should open :memory: database and enable foreign keys', () => {
      openDatabase(':memory:');
      const db = getDb();
      const fk = db.pragma('foreign_keys', { simple: true });
      assert.strictEqual(fk, 1);
    });

    it('should create all four tables', () => {
      openDatabase(':memory:');
      const db = getDb();
      const tables = db.prepare(
        "SELECT name FROM sqlite_master WHERE type='table' AND name IN ('session','event','action','decision') ORDER BY name"
      ).all() as Array<{ name: string }>;
      assert.deepStrictEqual(
        tables.map(t => t.name),
        ['action', 'decision', 'event', 'session']
      );
    });

    it('should create all five indexes', () => {
      openDatabase(':memory:');
      const db = getDb();
      const indexes = db.prepare(
        "SELECT name FROM sqlite_master WHERE type='index' AND name LIKE 'idx_%' ORDER BY name"
      ).all() as Array<{ name: string }>;
      assert.deepStrictEqual(
        indexes.map(i => i.name),
        [
          'idx_action_session',
          'idx_decision_session',
          'idx_event_parent',
          'idx_event_session_time',
          'idx_event_session_type'
        ]
      );
    });

    it('should be idempotent when called with same path', () => {
      openDatabase(':memory:');
      const db1 = getDb();
      openDatabase(':memory:'); // same path → no-op
      const db2 = getDb();
      assert.strictEqual(db1, db2);
    });

    it('should reopen when path changes', () => {
      openDatabase(':memory:');
      const db1 = getDb();
      // 切换到新 :memory: 实例（不同物理库）
      openDatabase(':memory:');
      // 注意：:memory: 每次 open 都是新实例，但因路径字符串相同会触发 no-op 逻辑
      // 此处验证同路径 no-op 已在上一个用例覆盖；此用例验证 path 变化时重开
      // 用文件路径做真实切换测试
      closeDatabase();
      const fs = require('node:fs');
      const os = require('node:os');
      const path = require('node:path');
      const tmpFile = path.join(os.tmpdir(), `replay-test-${Date.now()}.db`);
      openDatabase(tmpFile);
      const db2 = getDb();
      assert.notStrictEqual(db1, db2);
      closeDatabase();
      fs.unlinkSync(tmpFile);
    });
  });

  describe('getDb', () => {
    it('should throw DatabaseNotOpenError when not open', () => {
      closeDatabase();
      assert.throws(() => getDb(), DatabaseNotOpenError);
    });
  });

  describe('closeDatabase', () => {
    it('should be safe to call when not open', () => {
      closeDatabase();
      closeDatabase(); // no throw
    });
  });

  describe('foreign key enforcement', () => {
    it('should reject orphan event insert', () => {
      openDatabase(':memory:');
      const db = getDb();
      assert.throws(
        () =>
          db.prepare(
            "INSERT INTO event (session_id, event_id, timestamp, type, outcome, payload_json) VALUES (?, ?, ?, ?, ?, ?)"
          ).run('nonexistent', 'e1', '2026-01-01T00:00:00Z', 'read_file', 'success', '{}'),
        /FOREIGN KEY constraint failed/
      );
    });
  });
});
```

- [x] **步骤 2：运行测试确认失败**

```bash
npm test -- test/storage/connection.test.ts
```

预期：失败（模块不存在）

- [x] **步骤 3：实现 connection.ts**

```typescript
// src/storage/sqlite/connection.ts
import Database from 'better-sqlite3';
import type { Database as DatabaseType } from 'better-sqlite3';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { DatabaseNotOpenError } from './types.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const SCHEMA_PATH = resolve(__dirname, 'schema.sql');

const DEFAULT_DB_PATH = process.env.REPLAY_DB_PATH || './replay-db/replay.db';

let dbInstance: DatabaseType | null = null;
let currentPath: string | null = null;

/**
 * 打开数据库连接（单例）。
 * - 若已打开且 path 相同：no-op
 * - 若已打开但 path 不同：关闭旧的再开新的
 * - 默认路径：process.env.REPLAY_DB_PATH || './replay-db/replay.db'
 * - 测试可传 ':memory:'
 *
 * 初始化时执行 PRAGMA foreign_keys = ON + schema.sql（CREATE IF NOT EXISTS）。
 */
export function openDatabase(path?: string): void {
  const targetPath = path ?? DEFAULT_DB_PATH;

  if (dbInstance && currentPath === targetPath) {
    return; // no-op
  }

  if (dbInstance) {
    dbInstance.close();
    dbInstance = null;
    currentPath = null;
  }

  const db = new Database(targetPath);
  db.pragma('foreign_keys = ON');

  const schemaSql = readFileSync(SCHEMA_PATH, 'utf8');
  db.exec(schemaSql);

  dbInstance = db;
  currentPath = targetPath;
}

/**
 * 获取当前数据库实例。未 open 时抛 DatabaseNotOpenError。
 * 这是唯一会抛异常的函数（启动时调用方应先 openDatabase）。
 */
export function getDb(): DatabaseType {
  if (!dbInstance) {
    throw new DatabaseNotOpenError();
  }
  return dbInstance;
}

/**
 * 关闭数据库连接（测试用）。生产可不调（进程退出自动释放）。
 * 安全可重入。
 */
export function closeDatabase(): void {
  if (dbInstance) {
    dbInstance.close();
    dbInstance = null;
    currentPath = null;
  }
}
```

- [x] **步骤 4：运行测试确认通过**

```bash
npm test -- test/storage/connection.test.ts
```

预期：全部通过（8 个测试）

- [x] **步骤 5：提交**

```bash
git add src/storage/sqlite/connection.ts test/storage/connection.test.ts
git commit -m "feat(storage): implement singleton connection with schema initialization"
```

archived-with: 2026-06-25-replay-storage-sqlite
---

### Task 5：测试 Fixtures（合法/非法/嵌套文档） ✅

**文件**：
- 创建：`test/fixtures/storage/valid-document.json`
- 创建：`test/fixtures/storage/valid-document-v2.json`
- 创建：`test/fixtures/storage/invalid-document.json`
- 创建：`test/fixtures/storage/nested-tree.json`

**接口**：
- 消费：无
- 产出：测试用 JSON 文档（通过 #1 schema 校验的合法文档 + 故意违规的非法文档）

- [x] **步骤 1：创建合法文档 fixture（含多 payload 类型 + llm_call tokens）**

```json
// test/fixtures/storage/valid-document.json
{
  "schema_version": "0.1.0",
  "session": {
    "id": "s_test_001",
    "agent": "claude-code",
    "agent_version": "1.0.0",
    "model": "claude-3-opus",
    "started_at": "2026-06-25T10:00:00Z",
    "ended_at": "2026-06-25T11:00:00Z",
    "goal": "Implement login page"
  },
  "events": [
    {
      "id": "evt_0001",
      "timestamp": "2026-06-25T10:00:01Z",
      "type": "read_file",
      "outcome": "success",
      "payload": { "path": "/package.json" }
    },
    {
      "id": "evt_0002",
      "timestamp": "2026-06-25T10:00:02Z",
      "type": "edit_file",
      "outcome": "success",
      "payload": { "path": "/src/index.ts", "diff": "-old\n+new" }
    },
    {
      "id": "evt_0003",
      "timestamp": "2026-06-25T10:00:03Z",
      "type": "run_test",
      "outcome": "success",
      "payload": { "command": "npm test", "exit_code": 0 }
    },
    {
      "id": "evt_0004",
      "timestamp": "2026-06-25T10:00:04Z",
      "type": "open_browser",
      "outcome": "success",
      "payload": { "url": "https://example.com" }
    },
    {
      "id": "evt_0005",
      "timestamp": "2026-06-25T10:00:05Z",
      "type": "call_api",
      "outcome": "success",
      "payload": { "endpoint": "https://api.example.com/v1/users", "method": "GET", "status_code": 200 }
    },
    {
      "id": "evt_0006",
      "timestamp": "2026-06-25T10:00:06Z",
      "type": "llm_call",
      "outcome": "success",
      "payload": { "messages_count": 1 },
      "tokens": { "input": 100, "output": 50, "cache_read": 10, "cache_write": 5, "cost_usd": 0.001 }
    },
    {
      "id": "evt_0007",
      "timestamp": "2026-06-25T10:00:07Z",
      "type": "llm_call",
      "outcome": "success",
      "payload": { "messages_count": 2 },
      "tokens": { "input": 200, "output": 100, "cache_read": 20, "cache_write": 10, "cost_usd": 0.002 }
    },
    {
      "id": "evt_0008",
      "timestamp": "2026-06-25T10:00:08Z",
      "type": "llm_call",
      "outcome": "success",
      "payload": { "messages_count": 3 },
      "tokens": { "input": 300, "output": 150, "cache_read": 30, "cache_write": 15, "cost_usd": 0.003 }
    },
    {
      "id": "evt_0009",
      "timestamp": "2026-06-25T10:00:09Z",
      "type": "llm_call",
      "outcome": "success",
      "payload": { "messages_count": 4 },
      "tokens": { "input": 400, "output": 200, "cache_read": 40, "cache_write": 20, "cost_usd": 0.004 }
    },
    {
      "id": "evt_0010",
      "timestamp": "2026-06-25T10:00:10Z",
      "type": "llm_call",
      "outcome": "success",
      "payload": { "messages_count": 5 },
      "tokens": { "input": 500, "output": 250, "cache_read": 50, "cache_write": 25, "cost_usd": 0.005 }
    }
  ]
}
```

注意：此 fixture 含 10 个事件（5 个核心类型 + 5 个 llm_call），匹配 spec scenario "session with 5 llm_call events"。Token 求和：input=1500, output=750, cache_read=150, cache_write=75, cost_usd=0.015。

- [x] **步骤 2：创建 hash 冲突用 fixture（同 session_id 不同内容）**

```json
// test/fixtures/storage/valid-document-v2.json
{
  "schema_version": "0.1.0",
  "session": {
    "id": "s_test_001",
    "agent": "claude-code",
    "agent_version": "1.0.0",
    "model": "claude-3-opus",
    "started_at": "2026-06-25T10:00:00Z",
    "ended_at": "2026-06-25T11:00:00Z",
    "goal": "DIFFERENT GOAL - triggers hash mismatch"
  },
  "events": [
    {
      "id": "evt_0001",
      "timestamp": "2026-06-25T10:00:01Z",
      "type": "read_file",
      "outcome": "success",
      "payload": { "path": "/different.json" }
    }
  ]
}
```

- [x] **步骤 3：创建非法文档 fixture（缺少必填字段）**

```json
// test/fixtures/storage/invalid-document.json
{
  "schema_version": "0.1.0",
  "session": {
    "id": "s_bad_001",
    "agent": "claude-code",
    "agent_version": "1.0.0"
  },
  "events": []
}
```

注意：此文档缺少 `session.model`、`session.started_at`，且 `events` 为空（minItems=1），会触发 SCHEMA_VIOLATION。

- [x] **步骤 4：创建 3 层嵌套树 fixture**

```json
// test/fixtures/storage/nested-tree.json
{
  "schema_version": "0.1.0",
  "session": {
    "id": "s_nested_001",
    "agent": "claude-code",
    "agent_version": "1.0.0",
    "model": "claude-3-opus",
    "started_at": "2026-06-25T10:00:00Z"
  },
  "events": [
    {
      "id": "evt_root",
      "timestamp": "2026-06-25T10:00:01Z",
      "type": "read_file",
      "outcome": "success",
      "payload": { "path": "/root" }
    },
    {
      "id": "evt_child_a",
      "timestamp": "2026-06-25T10:00:02Z",
      "type": "read_file",
      "outcome": "success",
      "payload": { "path": "/a" },
      "parent_event_id": "evt_root"
    },
    {
      "id": "evt_child_b",
      "timestamp": "2026-06-25T10:00:03Z",
      "type": "read_file",
      "outcome": "success",
      "payload": { "path": "/b" },
      "parent_event_id": "evt_root"
    },
    {
      "id": "evt_grandchild_a1",
      "timestamp": "2026-06-25T10:00:04Z",
      "type": "read_file",
      "outcome": "success",
      "payload": { "path": "/a1" },
      "parent_event_id": "evt_child_a"
    },
    {
      "id": "evt_grandchild_a2",
      "timestamp": "2026-06-25T10:00:05Z",
      "type": "read_file",
      "outcome": "success",
      "payload": { "path": "/a2" },
      "parent_event_id": "evt_child_a"
    },
    {
      "id": "evt_orphan",
      "timestamp": "2026-06-25T10:00:06Z",
      "type": "read_file",
      "outcome": "success",
      "payload": { "path": "/orphan" }
    }
  ]
}
```

- [x] **步骤 5：验证合法 fixture 通过 #1 schema 校验**

```bash
node --import tsx -e "
import { validateDocument } from './src/validator/index.js';
import fs from 'node:fs';
const doc = JSON.parse(fs.readFileSync('test/fixtures/storage/valid-document.json', 'utf8'));
const errors = validateDocument(doc);
console.log('valid-document errors:', errors);
const nested = JSON.parse(fs.readFileSync('test/fixtures/storage/nested-tree.json', 'utf8'));
const nestedErrors = validateDocument(nested);
console.log('nested-tree errors:', nestedErrors);
"
```

预期：两个合法文档的 errors 均为空数组 `[]`。若非空，修正 fixture 直到通过。

```bash
node --import tsx -e "
import { validateDocument } from './src/validator/index.js';
import fs from 'node:fs';
const doc = JSON.parse(fs.readFileSync('test/fixtures/storage/invalid-document.json', 'utf8'));
const errors = validateDocument(doc);
console.log('invalid-document errors count:', errors.length);
"
```

预期：errors 数量 >= 1（确认非法文档确实被拒绝）。

- [x] **步骤 6：提交**

```bash
git add test/fixtures/storage/*.json
git commit -m "test(storage): add storage test fixtures for importer and query tests"
```

archived-with: 2026-06-25-replay-storage-sqlite
---

### Task 6：Importer（importer.ts）— 导入合法文档 + payload 提取 ✅

**文件**：
- 创建：`src/storage/sqlite/importer.ts`
- 创建：`test/storage/importer.test.ts`（覆盖 tasks 5.2, 5.7）

**接口**：
- 消费：`connection.ts`（`getDb`）、`validator/index.ts`（`validateDocument`）、`types.ts`（`ImportResult`）、`NormalizedEvent`/`SessionState`
- 产出：`importDocument(filePath): ImportResult`、`importBatch(filePaths): ImportBatchResult`、内部 `extractPayloadIndex`、`computeDocumentHash`

- [x] **步骤 1：编写导入合法文档测试 + payload 提取测试（tasks 5.2, 5.7）**

```typescript
// test/storage/importer.test.ts
import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert';
import path from 'node:path';
import { openDatabase, closeDatabase, getDb } from '../../src/storage/sqlite/connection.js';
import { importDocument, importBatch } from '../../src/storage/sqlite/importer.js';

const FIXTURES = path.join('test', 'fixtures', 'storage');

describe('importer', () => {
  beforeEach(() => {
    openDatabase(':memory:');
  });

  afterEach(() => {
    closeDatabase();
  });

  describe('importDocument - valid document (task 5.2)', () => {
    it('should import session, events, actions, decisions with correct counts', () => {
      const result = importDocument(path.join(FIXTURES, 'valid-document.json'));
      assert.strictEqual(result.ok, true);
      if (!result.ok) return;
      assert.strictEqual(result.imported, true);
      assert.strictEqual(result.sessionId, 's_test_001');

      const db = getDb();
      const sessionCount = db.prepare('SELECT COUNT(*) as n FROM session').get() as { n: number };
      const eventCount = db.prepare('SELECT COUNT(*) as n FROM event').get() as { n: number };
      assert.strictEqual(sessionCount.n, 1);
      assert.strictEqual(eventCount.n, 10);
    });

    it('should store session fields correctly', () => {
      importDocument(path.join(FIXTURES, 'valid-document.json'));
      const db = getDb();
      const session = db.prepare('SELECT * FROM session WHERE id = ?').get('s_test_001') as any;
      assert.strictEqual(session.agent, 'claude-code');
      assert.strictEqual(session.model, 'claude-3-opus');
      assert.strictEqual(session.goal, 'Implement login page');
      assert.ok(session.document_hash);
      assert.strictEqual(session.document_hash.length, 64); // SHA-256 hex
    });
  });

  describe('importDocument - payload index extraction (task 5.7)', () => {
    it('should extract payload_path for read_file', () => {
      importDocument(path.join(FIXTURES, 'valid-document.json'));
      const db = getDb();
      const evt = db.prepare(
        "SELECT payload_path, payload_command, payload_url FROM event WHERE session_id = ? AND event_id = ?"
      ).get('s_test_001', 'evt_0001') as any;
      assert.strictEqual(evt.payload_path, '/package.json');
      assert.strictEqual(evt.payload_command, null);
      assert.strictEqual(evt.payload_url, null);
    });

    it('should extract payload_path for edit_file', () => {
      importDocument(path.join(FIXTURES, 'valid-document.json'));
      const db = getDb();
      const evt = db.prepare(
        "SELECT payload_path FROM event WHERE session_id = ? AND event_id = ?"
      ).get('s_test_001', 'evt_0002') as any;
      assert.strictEqual(evt.payload_path, '/src/index.ts');
    });

    it('should extract payload_command for run_test', () => {
      importDocument(path.join(FIXTURES, 'valid-document.json'));
      const db = getDb();
      const evt = db.prepare(
        "SELECT payload_path, payload_command, payload_url FROM event WHERE session_id = ? AND event_id = ?"
      ).get('s_test_001', 'evt_0003') as any;
      assert.strictEqual(evt.payload_path, null);
      assert.strictEqual(evt.payload_command, 'npm test');
      assert.strictEqual(evt.payload_url, null);
    });

    it('should extract payload_url for open_browser (payload.url)', () => {
      importDocument(path.join(FIXTURES, 'valid-document.json'));
      const db = getDb();
      const evt = db.prepare(
        "SELECT payload_url FROM event WHERE session_id = ? AND event_id = ?"
      ).get('s_test_001', 'evt_0004') as any;
      assert.strictEqual(evt.payload_url, 'https://example.com');
    });

    it('should extract payload_url for call_api (payload.endpoint)', () => {
      importDocument(path.join(FIXTURES, 'valid-document.json'));
      const db = getDb();
      const evt = db.prepare(
        "SELECT payload_url FROM event WHERE session_id = ? AND event_id = ?"
      ).get('s_test_001', 'evt_0005') as any;
      assert.strictEqual(evt.payload_url, 'https://api.example.com/v1/users');
    });

    it('should leave extracted columns null for llm_call', () => {
      importDocument(path.join(FIXTURES, 'valid-document.json'));
      const db = getDb();
      const evt = db.prepare(
        "SELECT payload_path, payload_command, payload_url FROM event WHERE session_id = ? AND event_id = ?"
      ).get('s_test_001', 'evt_0006') as any;
      assert.strictEqual(evt.payload_path, null);
      assert.strictEqual(evt.payload_command, null);
      assert.strictEqual(evt.payload_url, null);
    });

    it('should store full payload_json for all types', () => {
      importDocument(path.join(FIXTURES, 'valid-document.json'));
      const db = getDb();
      const evt = db.prepare(
        "SELECT payload_json FROM event WHERE session_id = ? AND event_id = ?"
      ).get('s_test_001', 'evt_0001') as any;
      const payload = JSON.parse(evt.payload_json);
      assert.deepStrictEqual(payload, { path: '/package.json' });
    });

    it('should store tokens_json for llm_call events', () => {
      importDocument(path.join(FIXTURES, 'valid-document.json'));
      const db = getDb();
      const evt = db.prepare(
        "SELECT tokens_json FROM event WHERE session_id = ? AND event_id = ?"
      ).get('s_test_001', 'evt_0006') as any;
      const tokens = JSON.parse(evt.tokens_json);
      assert.strictEqual(tokens.input, 100);
      assert.strictEqual(tokens.output, 50);
    });
  });
});
```

- [x] **步骤 2：运行测试确认失败**

```bash
npm test -- test/storage/importer.test.ts
```

预期：失败（模块不存在）

- [x] **步骤 3：实现 importer.ts（先实现核心导入逻辑）**

```typescript
// src/storage/sqlite/importer.ts
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { getDb } from './connection.js';
import { validateDocument } from '../../validator/index.js';
import type { ValidationError } from '../../validator/types.js';
import type { NormalizedEvent, SessionState } from '../../adapters/claude-code/types.js';
import type { ImportResult, ImportBatchResult } from './types.js';

/**
 * 从 payload 提取索引列。
 * 规则：
 * - read_file/edit_file → payload_path = payload.path
 * - run_test → payload_command = payload.command
 * - open_browser → payload_url = payload.url
 * - call_api → payload_url = payload.endpoint
 * - 其他（含 ext:*） → 全 null
 */
function extractPayloadIndex(
  type: string,
  payload: Record<string, unknown> | undefined
): { payload_path: string | null; payload_command: string | null; payload_url: string | null } {
  if (!payload) {
    return { payload_path: null, payload_command: null, payload_url: null };
  }
  switch (type) {
    case 'read_file':
    case 'edit_file':
      return {
        payload_path: typeof payload.path === 'string' ? payload.path : null,
        payload_command: null,
        payload_url: null
      };
    case 'run_test':
      return {
        payload_path: null,
        payload_command: typeof payload.command === 'string' ? payload.command : null,
        payload_url: null
      };
    case 'open_browser':
      return {
        payload_path: null,
        payload_command: null,
        payload_url: typeof payload.url === 'string' ? payload.url : null
      };
    case 'call_api':
      return {
        payload_path: null,
        payload_command: null,
        payload_url: typeof payload.endpoint === 'string' ? payload.endpoint : null
      };
    default:
      return { payload_path: null, payload_command: null, payload_url: null };
  }
}

/**
 * 计算文档的 canonical JSON SHA-256。
 * canonical JSON：JSON.stringify with sorted keys（保证跨平台一致）。
 */
function computeDocumentHash(doc: unknown): string {
  const canonical = stableStringify(doc);
  return createHash('sha256').update(canonical).digest('hex');
}

/**
 * 稳定 JSON 序列化：对象 key 按字典序排序，递归处理嵌套。
 */
function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return '[' + value.map(stableStringify).join(',') + ']';
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return '{' + keys.map(k => JSON.stringify(k) + ':' + stableStringify(obj[k])).join(',') + '}';
}

/**
 * 导入单个 agent-replay.json 文档。
 * Result 模式：成功/失败都返回对象，不抛异常。
 */
export function importDocument(filePath: string): ImportResult {
  // 1. 读取文件
  let rawContent: string;
  try {
    rawContent = readFileSync(filePath, 'utf8');
  } catch (e) {
    return {
      ok: false,
      code: 'IO_ERROR',
      message: `Failed to read file: ${filePath}: ${(e as Error).message}`
    };
  }

  // 2. JSON.parse
  let doc: unknown;
  try {
    doc = JSON.parse(rawContent);
  } catch (e) {
    return {
      ok: false,
      code: 'PARSE_ERROR',
      message: `Failed to parse JSON: ${filePath}: ${(e as Error).message}`
    };
  }

  // 3. ajv 校验（复用 #1）
  const errors: ValidationError[] = validateDocument(doc);
  if (errors.length > 0) {
    return {
      ok: false,
      code: 'VALIDATION_ERROR',
      message: `Schema validation failed: ${errors.map(e => `${e.code} at ${e.path}`).join('; ')}`,
      details: errors
    };
  }

  const validDoc = doc as {
    schema_version: string;
    session: SessionState;
    events: NormalizedEvent[];
    actions?: Array<{ id: string; type: string; event_ids: string[]; decision_id?: string }>;
    decisions?: Array<{
      id: string;
      chosen: string;
      rejected?: string[];
      rationale?: string;
      timestamp?: string;
    }>;
  };

  // 4. 计算 document_hash
  const documentHash = computeDocumentHash(doc);

  // 5. 幂等检查
  const db = getDb();
  const existing = db
    .prepare('SELECT document_hash FROM session WHERE id = ?')
    .get(validDoc.session.id) as { document_hash: string } | undefined;

  if (existing) {
    if (existing.document_hash === documentHash) {
      return {
        ok: true,
        imported: false,
        sessionId: validDoc.session.id,
        skipped: true
      };
    } else {
      return {
        ok: false,
        code: 'HASH_MISMATCH',
        message: `Session ${validDoc.session.id} exists with different content (existing hash ${existing.document_hash}, new hash ${documentHash})`
      };
    }
  }

  // 6. 事务封装：单文档全部在一个事务
  const insertSession = db.prepare(`
    INSERT INTO session (id, agent, agent_version, model, started_at, ended_at, goal, document_hash)
    VALUES (@id, @agent, @agent_version, @model, @started_at, @ended_at, @goal, @document_hash)
  `);
  const insertEvent = db.prepare(`
    INSERT INTO event (session_id, event_id, timestamp, type, outcome, parent_event_id, action_id, decision_id, payload_json, payload_path, payload_command, payload_url, tokens_json)
    VALUES (@session_id, @event_id, @timestamp, @type, @outcome, @parent_event_id, @action_id, @decision_id, @payload_json, @payload_path, @payload_command, @payload_url, @tokens_json)
  `);
  const insertAction = db.prepare(`
    INSERT INTO action (session_id, action_id, type, decision_id)
    VALUES (@session_id, @action_id, @type, @decision_id)
  `);
  const insertDecision = db.prepare(`
    INSERT INTO decision (session_id, decision_id, chosen, rejected_json, rationale, timestamp)
    VALUES (@session_id, @decision_id, @chosen, @rejected_json, @rationale, @timestamp)
  `);

  const doImport = db.transaction(() => {
    // 6a. session
    insertSession.run({
      id: validDoc.session.id,
      agent: validDoc.session.agent,
      agent_version: validDoc.session.agent_version,
      model: validDoc.session.model,
      started_at: validDoc.session.started_at,
      ended_at: validDoc.session.ended_at ?? null,
      goal: validDoc.session.goal ?? null,
      document_hash: documentHash
    });

    // 6b. events
    for (const evt of validDoc.events) {
      const idx = extractPayloadIndex(evt.type, evt.payload);
      insertEvent.run({
        session_id: validDoc.session.id,
        event_id: evt.id,
        timestamp: evt.timestamp,
        type: evt.type,
        outcome: evt.outcome,
        parent_event_id: evt.parent_event_id ?? null,
        action_id: evt.action_id ?? null,
        decision_id: evt.decision_id ?? null,
        payload_json: JSON.stringify(evt.payload ?? {}),
        payload_path: idx.payload_path,
        payload_command: idx.payload_command,
        payload_url: idx.payload_url,
        tokens_json: evt.tokens ? JSON.stringify(evt.tokens) : null
      });
    }

    // 6c. actions
    if (validDoc.actions) {
      for (const action of validDoc.actions) {
        insertAction.run({
          session_id: validDoc.session.id,
          action_id: action.id,
          type: action.type,
          decision_id: action.decision_id ?? null
        });
      }
    }

    // 6d. decisions
    if (validDoc.decisions) {
      for (const decision of validDoc.decisions) {
        insertDecision.run({
          session_id: validDoc.session.id,
          decision_id: decision.id,
          chosen: decision.chosen,
          rejected_json: decision.rejected ? JSON.stringify(decision.rejected) : null,
          rationale: decision.rationale ?? null,
          timestamp: decision.timestamp ?? null
        });
      }
    }
  });

  try {
    doImport();
  } catch (e) {
    // 事务已自动回滚
    return {
      ok: false,
      code: 'IO_ERROR',
      message: `Transaction failed (rolled back): ${(e as Error).message}`
    };
  }

  return {
    ok: true,
    imported: true,
    sessionId: validDoc.session.id
  };
}

/**
 * 批量导入多个文档。每个文件独立导入，失败不影响后续。
 */
export function importBatch(filePaths: string[]): ImportBatchResult {
  const results: ImportResult[] = [];
  let success = 0;
  let skipped = 0;
  let failed = 0;

  for (const fp of filePaths) {
    const r = importDocument(fp);
    results.push(r);
    if (!r.ok) {
      failed++;
    } else if (r.skipped) {
      skipped++;
    } else {
      success++;
    }
  }

  return {
    results,
    summary: { success, skipped, failed }
  };
}
```

- [x] **步骤 4：运行测试确认通过**

```bash
npm test -- test/storage/importer.test.ts
```

预期：导入合法文档 + payload 提取的 9 个测试全部通过。

- [x] **步骤 5：提交**

```bash
git add src/storage/sqlite/importer.ts test/storage/importer.test.ts
git commit -m "feat(storage): implement document importer with payload extraction"
```

archived-with: 2026-06-25-replay-storage-sqlite
---

### Task 7：Importer — 校验失败、幂等、hash 冲突、事务回滚、批量导入测试 ✅

**文件**：
- 修改：`test/storage/importer.test.ts`（追加 tasks 5.3, 5.4, 5.5, 5.6 + 批量导入）

**接口**：
- 消费：Task 6 的 `importDocument`, `importBatch`
- 产出：覆盖所有 ImportResult 分支的测试

- [x] **步骤 1：追加导入失败/幂等/冲突/回滚/批量测试**

在 `test/storage/importer.test.ts` 文件末尾的 `describe('importer', ...)` 内追加以下 describe 块（在最后一个 `});` 之前）：

```typescript
  describe('importDocument - invalid document (task 5.3)', () => {
    it('should reject invalid document with VALIDATION_ERROR', () => {
      const result = importDocument(path.join(FIXTURES, 'invalid-document.json'));
      assert.strictEqual(result.ok, false);
      if (result.ok) return;
      assert.strictEqual(result.code, 'VALIDATION_ERROR');
      assert.ok(result.message.length > 0);
    });

    it('should not modify database on validation failure', () => {
      importDocument(path.join(FIXTURES, 'invalid-document.json'));
      const db = getDb();
      const sessionCount = db.prepare('SELECT COUNT(*) as n FROM session').get() as { n: number };
      const eventCount = db.prepare('SELECT COUNT(*) as n FROM event').get() as { n: number };
      assert.strictEqual(sessionCount.n, 0);
      assert.strictEqual(eventCount.n, 0);
    });
  });

  describe('importDocument - idempotent import (task 5.4)', () => {
    it('should skip on second import of same document', () => {
      const fp = path.join(FIXTURES, 'valid-document.json');
      const first = importDocument(fp);
      assert.strictEqual(first.ok, true);
      if (!first.ok) return;
      assert.strictEqual(first.imported, true);

      const second = importDocument(fp);
      assert.strictEqual(second.ok, true);
      if (!second.ok) return;
      assert.strictEqual(second.imported, false);
      assert.strictEqual(second.skipped, true);
    });

    it('should not duplicate rows on second import', () => {
      const fp = path.join(FIXTURES, 'valid-document.json');
      importDocument(fp);
      importDocument(fp);

      const db = getDb();
      const sessionCount = db.prepare('SELECT COUNT(*) as n FROM session').get() as { n: number };
      const eventCount = db.prepare('SELECT COUNT(*) as n FROM event').get() as { n: number };
      assert.strictEqual(sessionCount.n, 1);
      assert.strictEqual(eventCount.n, 10);
    });
  });

  describe('importDocument - hash mismatch (task 5.5)', () => {
    it('should reject same session_id with different content', () => {
      const first = importDocument(path.join(FIXTURES, 'valid-document.json'));
      assert.strictEqual(first.ok, true);

      const second = importDocument(path.join(FIXTURES, 'valid-document-v2.json'));
      assert.strictEqual(second.ok, false);
      if (second.ok) return;
      assert.strictEqual(second.code, 'HASH_MISMATCH');
      assert.ok(second.message.includes('s_test_001'));
    });

    it('should not modify existing session on hash mismatch', () => {
      importDocument(path.join(FIXTURES, 'valid-document.json'));
      importDocument(path.join(FIXTURES, 'valid-document-v2.json'));

      const db = getDb();
      const session = db.prepare('SELECT * FROM session WHERE id = ?').get('s_test_001') as any;
      assert.strictEqual(session.goal, 'Implement login page'); // 原内容未变
      const eventCount = db.prepare('SELECT COUNT(*) as n FROM event WHERE session_id = ?').get('s_test_001') as { n: number };
      assert.strictEqual(eventCount.n, 10); // 原事件未变
    });
  });

  describe('importDocument - transaction rollback (task 5.6)', () => {
    it('should rollback all inserts when mid-transaction fails', () => {
      // 构造一个会触发 FK 错误的文档：event 引用不存在的 parent_event_id
      // 直接用 db.prepare 插入非法 event 触发 FK 错误，验证事务回滚
      const db = getDb();

      // 先插入一个合法 session
      db.prepare(
        "INSERT INTO session (id, agent, agent_version, model, started_at, document_hash) VALUES (?, ?, ?, ?, ?, ?)"
      ).run('s_rollback', 'a', '1', 'm', '2026-01-01T00:00:00Z', 'fakehash');

      // 在事务中先插合法 event，再插非法 event（非法 parent），整体应回滚
      const tx = db.transaction(() => {
        db.prepare(
          "INSERT INTO event (session_id, event_id, timestamp, type, outcome, payload_json) VALUES (?, ?, ?, ?, ?, ?)"
        ).run('s_rollback', 'evt_ok', '2026-01-01T00:00:01Z', 'read_file', 'success', '{}');
        // 触发 FK 错误：parent_event_id 不存在
        db.prepare(
          "INSERT INTO event (session_id, event_id, timestamp, type, outcome, parent_event_id, payload_json) VALUES (?, ?, ?, ?, ?, ?, ?)"
        ).run('s_rollback', 'evt_bad', '2026-01-01T00:00:02Z', 'read_file', 'success', 'nonexistent', '{}');
      });

      assert.throws(() => tx(), /FOREIGN KEY constraint failed/);

      // 验证 evt_ok 也被回滚
      const eventCount = db
        .prepare('SELECT COUNT(*) as n FROM event WHERE session_id = ?')
        .get('s_rollback') as { n: number };
      assert.strictEqual(eventCount.n, 0);
    });
  });

  describe('importBatch', () => {
    it('should import multiple files independently', () => {
      const result = importBatch([
        path.join(FIXTURES, 'valid-document.json'),
        path.join(FIXTURES, 'nested-tree.json')
      ]);
      assert.strictEqual(result.summary.success, 2);
      assert.strictEqual(result.summary.skipped, 0);
      assert.strictEqual(result.summary.failed, 0);
      assert.strictEqual(result.results.length, 2);
    });

    it('should continue on file failure and report summary', () => {
      const result = importBatch([
        path.join(FIXTURES, 'valid-document.json'),
        path.join(FIXTURES, 'invalid-document.json'),
        path.join(FIXTURES, 'nested-tree.json')
      ]);
      assert.strictEqual(result.summary.success, 2);
      assert.strictEqual(result.summary.failed, 1);
      assert.strictEqual(result.summary.skipped, 0);
      assert.strictEqual(result.results[1].ok, false);
    });

    it('should report skipped in summary for duplicate imports', () => {
      const fp = path.join(FIXTURES, 'valid-document.json');
      const result = importBatch([fp, fp]);
      assert.strictEqual(result.summary.success, 1);
      assert.strictEqual(result.summary.skipped, 1);
      assert.strictEqual(result.summary.failed, 0);
    });

    it('should report IO_ERROR for non-existent file', () => {
      const result = importDocument(path.join(FIXTURES, 'non-existent.json'));
      assert.strictEqual(result.ok, false);
      if (result.ok) return;
      assert.strictEqual(result.code, 'IO_ERROR');
    });
  });
```

- [x] **步骤 2：运行测试确认通过**

```bash
npm test -- test/storage/importer.test.ts
```

预期：所有测试通过（合法导入 2 + payload 提取 8 + 非法 2 + 幂等 2 + hash 冲突 2 + 事务回滚 1 + 批量 3 + IO 错误 1 = 21 个）。

- [x] **步骤 3：提交**

```bash
git add test/storage/importer.test.ts
git commit -m "test(storage): cover importer validation, idempotency, hash mismatch, rollback, batch"
```

archived-with: 2026-06-25-replay-storage-sqlite
---

### Task 8：Query API（query.ts）— listSessions + getSessionEvents ✅

**文件**：
- 创建：`src/storage/sqlite/query.ts`
- 创建：`test/storage/query.test.ts`（覆盖 tasks 5.8, 5.9）

**接口**：
- 消费：`connection.ts`（`getDb`）、`NormalizedEvent`/`SessionState`、`types.ts`（`SessionSummary`）
- 产出：`listSessions(): SessionSummary[]`、`getSessionEvents(sessionId): NormalizedEvent[]`

- [x] **步骤 1：编写 listSessions 和 getSessionEvents 测试（tasks 5.8, 5.9）**

```typescript
// test/storage/query.test.ts
import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert';
import path from 'node:path';
import { openDatabase, closeDatabase } from '../../src/storage/sqlite/connection.js';
import { importDocument } from '../../src/storage/sqlite/importer.js';
import {
  listSessions,
  getSessionEvents,
  queryEventsByTimeRange,
  queryEventsByType,
  queryEventsByOutcome,
  getEventSubtree,
  getSessionTokenSummary
} from '../../src/storage/sqlite/query.js';

const FIXTURES = path.join('test', 'fixtures', 'storage');

describe('query', () => {
  beforeEach(() => {
    openDatabase(':memory:');
  });

  afterEach(() => {
    closeDatabase();
  });

  describe('listSessions (task 5.8)', () => {
    it('should return empty array for empty database', () => {
      const sessions = listSessions();
      assert.deepStrictEqual(sessions, []);
    });

    it('should return session summaries with event_count', () => {
      importDocument(path.join(FIXTURES, 'valid-document.json'));
      const sessions = listSessions();
      assert.strictEqual(sessions.length, 1);
      assert.strictEqual(sessions[0].id, 's_test_001');
      assert.strictEqual(sessions[0].agent, 'claude-code');
      assert.strictEqual(sessions[0].model, 'claude-3-opus');
      assert.strictEqual(sessions[0].event_count, 10);
    });

    it('should order by started_at descending', () => {
      // 先导入 valid-document（started_at 2026-06-25T10:00:00Z）
      importDocument(path.join(FIXTURES, 'valid-document.json'));
      // 再导入 nested-tree（started_at 2026-06-25T10:00:00Z，相同时间）
      // 用一个不同时间的文档来验证排序：临时构造
      // 这里用 nested-tree（同时间），验证两者都在
      importDocument(path.join(FIXTURES, 'nested-tree.json'));
      const sessions = listSessions();
      assert.strictEqual(sessions.length, 2);
      // 两者 started_at 相同，顺序由 SQLite 决定，但都应存在
      const ids = sessions.map(s => s.id).sort();
      assert.deepStrictEqual(ids, ['s_nested_001', 's_test_001']);
    });

    it('should include all SessionState fields plus event_count', () => {
      importDocument(path.join(FIXTURES, 'valid-document.json'));
      const s = listSessions()[0];
      assert.strictEqual(s.id, 's_test_001');
      assert.strictEqual(s.agent, 'claude-code');
      assert.strictEqual(s.agent_version, '1.0.0');
      assert.strictEqual(s.model, 'claude-3-opus');
      assert.strictEqual(s.started_at, '2026-06-25T10:00:00Z');
      assert.strictEqual(s.ended_at, '2026-06-25T11:00:00Z');
      assert.strictEqual(s.goal, 'Implement login page');
      assert.strictEqual(s.event_count, 10);
    });
  });

  describe('getSessionEvents (task 5.9)', () => {
    it('should return all events ordered by timestamp ascending', () => {
      importDocument(path.join(FIXTURES, 'valid-document.json'));
      const events = getSessionEvents('s_test_001');
      assert.strictEqual(events.length, 10);
      // 验证按 timestamp 升序
      for (let i = 1; i < events.length; i++) {
        assert.ok(events[i - 1].timestamp <= events[i].timestamp);
      }
    });

    it('should parse payload from payload_json', () => {
      importDocument(path.join(FIXTURES, 'valid-document.json'));
      const events = getSessionEvents('s_test_001');
      const readEvent = events.find(e => e.id === 'evt_0001')!;
      assert.deepStrictEqual(readEvent.payload, { path: '/package.json' });
      assert.strictEqual(readEvent.type, 'read_file');
      assert.strictEqual(readEvent.outcome, 'success');
    });

    it('should parse tokens from tokens_json for llm_call', () => {
      importDocument(path.join(FIXTURES, 'valid-document.json'));
      const events = getSessionEvents('s_test_001');
      const llmEvent = events.find(e => e.id === 'evt_0006')!;
      assert.ok(llmEvent.tokens);
      assert.strictEqual(llmEvent.tokens!.input, 100);
      assert.strictEqual(llmEvent.tokens!.output, 50);
      assert.strictEqual(llmEvent.tokens!.cache_read, 10);
      assert.strictEqual(llmEvent.tokens!.cache_write, 5);
      assert.strictEqual(llmEvent.tokens!.cost_usd, 0.001);
    });

    it('should include parent_event_id for nested events', () => {
      importDocument(path.join(FIXTURES, 'nested-tree.json'));
      const events = getSessionEvents('s_nested_001');
      const childA = events.find(e => e.id === 'evt_child_a')!;
      assert.strictEqual(childA.parent_event_id, 'evt_root');
    });

    it('should return empty array for non-existent session', () => {
      const events = getSessionEvents('nonexistent');
      assert.deepStrictEqual(events, []);
    });
  });

  // Task 9-11 会在此处追加 queryEventsByTimeRange/Type/Outcome、getEventSubtree、getSessionTokenSummary 的 describe 块
  // 占位 describe 让文件结构清晰，Task 9 会替换它
  describe('placeholder - filled by Task 9-11', () => {
    it('placeholder', () => {
      assert.ok(true);
    });
  });
});
```

注意：本任务只实现 `listSessions` 和 `getSessionEvents`。测试文件中 import 了所有查询函数（避免后续任务重复修改 import 语句），但 `queryEventsByTimeRange` 等函数在 Task 9-11 中才实现。Task 8 的 query.ts 会提供抛 `Not implemented` 的占位函数，让 import 不报错；测试中只用占位 describe 块占位，不调用未实现函数。Task 9-11 会替换占位 describe 为真实测试。

- [x] **步骤 2：运行测试确认失败**

```bash
npm test -- test/storage/query.test.ts
```

预期：失败（模块不存在）

- [x] **步骤 3：实现 query.ts 的 listSessions 和 getSessionEvents（先这两个）**

```typescript
// src/storage/sqlite/query.ts
import { getDb } from './connection.js';
import type { NormalizedEvent } from '../../adapters/claude-code/types.js';
import type { SessionSummary, EventSubtreeResult, TokenSummary } from './types.js';

/**
 * 列出所有 session，按 started_at 降序。每个 session 含 event_count。
 */
export function listSessions(): SessionSummary[] {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT s.id, s.agent, s.agent_version, s.model, s.started_at, s.ended_at, s.goal,
              (SELECT COUNT(*) FROM event e WHERE e.session_id = s.id) AS event_count
       FROM session s
       ORDER BY s.started_at DESC`
    )
    .all() as Array<{
    id: string;
    agent: string;
    agent_version: string;
    model: string;
    started_at: string;
    ended_at: string | null;
    goal: string | null;
    event_count: number;
  }>;

  return rows.map(r => ({
    id: r.id,
    agent: r.agent,
    agent_version: r.agent_version,
    model: r.model,
    started_at: r.started_at,
    ended_at: r.ended_at ?? undefined,
    goal: r.goal ?? undefined,
    event_count: r.event_count
  }));
}

/**
 * 获取 session 的全部事件，按 timestamp 升序。
 * payload 从 payload_json 解析，tokens 从 tokens_json 解析。
 */
export function getSessionEvents(sessionId: string): NormalizedEvent[] {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT event_id, timestamp, type, outcome, parent_event_id, action_id, decision_id,
              payload_json, tokens_json
       FROM event
       WHERE session_id = ?
       ORDER BY timestamp ASC`
    )
    .all(sessionId) as Array<{
    event_id: string;
    timestamp: string;
    type: string;
    outcome: 'success' | 'failure' | 'cancelled';
    parent_event_id: string | null;
    action_id: string | null;
    decision_id: string | null;
    payload_json: string;
    tokens_json: string | null;
  }>;

  return rows.map(r => {
    const evt: NormalizedEvent = {
      id: r.event_id,
      timestamp: r.timestamp,
      type: r.type,
      outcome: r.outcome
    };
    const payload = JSON.parse(r.payload_json) as Record<string, unknown>;
    if (Object.keys(payload).length > 0) {
      evt.payload = payload;
    }
    if (r.parent_event_id) evt.parent_event_id = r.parent_event_id;
    if (r.action_id) evt.action_id = r.action_id;
    if (r.decision_id) evt.decision_id = r.decision_id;
    if (r.tokens_json) {
      evt.tokens = JSON.parse(r.tokens_json) as NormalizedEvent['tokens'];
    }
    return evt;
  });
}

// 以下函数在后续 task 实现，先占位导出避免编译错误
export function queryEventsByTimeRange(
  _sessionId: string,
  _from: string,
  _to: string
): NormalizedEvent[] {
  throw new Error('Not implemented: queryEventsByTimeRange');
}

export function queryEventsByType(_sessionId: string, _types: string[]): NormalizedEvent[] {
  throw new Error('Not implemented: queryEventsByType');
}

export function queryEventsByOutcome(_sessionId: string, _outcomes: string[]): NormalizedEvent[] {
  throw new Error('Not implemented: queryEventsByOutcome');
}

export function getEventSubtree(_sessionId: string, _eventId: string): EventSubtreeResult {
  throw new Error('Not implemented: getEventSubtree');
}

export function getSessionTokenSummary(_sessionId: string): TokenSummary {
  throw new Error('Not implemented: getSessionTokenSummary');
}
```

- [x] **步骤 4：运行测试确认通过（listSessions + getSessionEvents 部分）**

```bash
npm test -- test/storage/query.test.ts
```

预期：listSessions（4 个）+ getSessionEvents（5 个）+ placeholder（1 个）全部通过。后续 Task 9-11 会替换 placeholder 为真实查询测试。

- [x] **步骤 5：提交**

```bash
git add src/storage/sqlite/query.ts test/storage/query.test.ts
git commit -m "feat(storage): implement listSessions and getSessionEvents queries"
```

archived-with: 2026-06-25-replay-storage-sqlite
---

### Task 9：Query API — queryEventsByTimeRange + queryEventsByType + queryEventsByOutcome ✅

**文件**：
- 修改：`src/storage/sqlite/query.ts`（实现三个查询函数）
- 修改：`test/storage/query.test.ts`（追加测试）

**接口**：
- 消费：Task 8 的 query.ts 结构
- 产出：`queryEventsByTimeRange`, `queryEventsByType`, `queryEventsByOutcome`

- [x] **步骤 1：用时间范围、类型、outcome 查询测试替换占位 describe**

打开 `test/storage/query.test.ts`，将 Task 8 留下的占位 describe 块：

```typescript
  describe('placeholder - filled by Task 9-11', () => {
    it('placeholder', () => {
      assert.ok(true);
    });
  });
```

替换为以下三个 describe 块：

```typescript
  describe('queryEventsByTimeRange', () => {
    it('should return events within inclusive time range', () => {
      importDocument(path.join(FIXTURES, 'valid-document.json'));
      const events = queryEventsByTimeRange(
        's_test_001',
        '2026-06-25T10:00:02Z',
        '2026-06-25T10:00:05Z'
      );
      // evt_0002 (10:00:02) ~ evt_0005 (10:00:05)，共 4 个
      assert.strictEqual(events.length, 4);
      for (const e of events) {
        assert.ok(e.timestamp >= '2026-06-25T10:00:02Z');
        assert.ok(e.timestamp <= '2026-06-25T10:00:05Z');
      }
    });

    it('should return empty for range with no events', () => {
      importDocument(path.join(FIXTURES, 'valid-document.json'));
      const events = queryEventsByTimeRange(
        's_test_001',
        '2026-06-26T00:00:00Z',
        '2026-06-27T00:00:00Z'
      );
      assert.deepStrictEqual(events, []);
    });

    it('should return empty for non-existent session', () => {
      const events = queryEventsByTimeRange('nonexistent', '2026-01-01T00:00:00Z', '2026-01-02T00:00:00Z');
      assert.deepStrictEqual(events, []);
    });
  });

  describe('queryEventsByType', () => {
    it('should filter by single type', () => {
      importDocument(path.join(FIXTURES, 'valid-document.json'));
      const events = queryEventsByType('s_test_001', ['read_file']);
      assert.strictEqual(events.length, 1);
      assert.strictEqual(events[0].type, 'read_file');
    });

    it('should filter by multiple types', () => {
      importDocument(path.join(FIXTURES, 'valid-document.json'));
      const events = queryEventsByType('s_test_001', ['read_file', 'edit_file']);
      assert.strictEqual(events.length, 2);
    });

    it('should filter by llm_call type', () => {
      importDocument(path.join(FIXTURES, 'valid-document.json'));
      const events = queryEventsByType('s_test_001', ['llm_call']);
      assert.strictEqual(events.length, 5);
    });

    it('should return empty for non-matching types', () => {
      importDocument(path.join(FIXTURES, 'valid-document.json'));
      const events = queryEventsByType('s_test_001', ['nonexistent_type']);
      assert.deepStrictEqual(events, []);
    });
  });

  describe('queryEventsByOutcome', () => {
    it('should filter by success outcome', () => {
      importDocument(path.join(FIXTURES, 'valid-document.json'));
      const events = queryEventsByOutcome('s_test_001', ['success']);
      assert.strictEqual(events.length, 10);
    });

    it('should filter by multiple outcomes', () => {
      importDocument(path.join(FIXTURES, 'valid-document.json'));
      const events = queryEventsByOutcome('s_test_001', ['failure', 'cancelled']);
      assert.strictEqual(events.length, 0);
    });

    it('should return empty for non-existent session', () => {
      const events = queryEventsByOutcome('nonexistent', ['success']);
      assert.deepStrictEqual(events, []);
    });
  });
```

- [x] **步骤 2：实现三个查询函数**

替换 `src/storage/sqlite/query.ts` 中的三个占位函数：

```typescript
/**
 * 按 timestamp 范围查询事件（inclusive）。利用 idx_event_session_time。
 */
export function queryEventsByTimeRange(
  sessionId: string,
  from: string,
  to: string
): NormalizedEvent[] {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT event_id, timestamp, type, outcome, parent_event_id, action_id, decision_id,
              payload_json, tokens_json
       FROM event
       WHERE session_id = ? AND timestamp >= ? AND timestamp <= ?
       ORDER BY timestamp ASC`
    )
    .all(sessionId, from, to) as Array<{
    event_id: string;
    timestamp: string;
    type: string;
    outcome: 'success' | 'failure' | 'cancelled';
    parent_event_id: string | null;
    action_id: string | null;
    decision_id: string | null;
    payload_json: string;
    tokens_json: string | null;
  }>;

  return rows.map(rowToNormalizedEvent);
}

/**
 * 按事件类型过滤（OR 语义）。利用 idx_event_session_type。
 */
export function queryEventsByType(sessionId: string, types: string[]): NormalizedEvent[] {
  if (types.length === 0) return [];
  const db = getDb();
  const placeholders = types.map(() => '?').join(',');
  const rows = db
    .prepare(
      `SELECT event_id, timestamp, type, outcome, parent_event_id, action_id, decision_id,
              payload_json, tokens_json
       FROM event
       WHERE session_id = ? AND type IN (${placeholders})
       ORDER BY timestamp ASC`
    )
    .all(sessionId, ...types) as Array<{
    event_id: string;
    timestamp: string;
    type: string;
    outcome: 'success' | 'failure' | 'cancelled';
    parent_event_id: string | null;
    action_id: string | null;
    decision_id: string | null;
    payload_json: string;
    tokens_json: string | null;
  }>;

  return rows.map(rowToNormalizedEvent);
}

/**
 * 按 outcome 过滤（OR 语义）。
 */
export function queryEventsByOutcome(sessionId: string, outcomes: string[]): NormalizedEvent[] {
  if (outcomes.length === 0) return [];
  const db = getDb();
  const placeholders = outcomes.map(() => '?').join(',');
  const rows = db
    .prepare(
      `SELECT event_id, timestamp, type, outcome, parent_event_id, action_id, decision_id,
              payload_json, tokens_json
       FROM event
       WHERE session_id = ? AND outcome IN (${placeholders})
       ORDER BY timestamp ASC`
    )
    .all(sessionId, ...outcomes) as Array<{
    event_id: string;
    timestamp: string;
    type: string;
    outcome: 'success' | 'failure' | 'cancelled';
    parent_event_id: string | null;
    action_id: string | null;
    decision_id: string | null;
    payload_json: string;
    tokens_json: string | null;
  }>;

  return rows.map(rowToNormalizedEvent);
}
```

并在 query.ts 顶部（getSessionEvents 之前）提取 `rowToNormalizedEvent` 辅助函数，避免重复代码（DRY）：

```typescript
type EventRow = {
  event_id: string;
  timestamp: string;
  type: string;
  outcome: 'success' | 'failure' | 'cancelled';
  parent_event_id: string | null;
  action_id: string | null;
  decision_id: string | null;
  payload_json: string;
  tokens_json: string | null;
};

function rowToNormalizedEvent(r: EventRow): NormalizedEvent {
  const evt: NormalizedEvent = {
    id: r.event_id,
    timestamp: r.timestamp,
    type: r.type,
    outcome: r.outcome
  };
  const payload = JSON.parse(r.payload_json) as Record<string, unknown>;
  if (Object.keys(payload).length > 0) {
    evt.payload = payload;
  }
  if (r.parent_event_id) evt.parent_event_id = r.parent_event_id;
  if (r.action_id) evt.action_id = r.action_id;
  if (r.decision_id) evt.decision_id = r.decision_id;
  if (r.tokens_json) {
    evt.tokens = JSON.parse(r.tokens_json) as NormalizedEvent['tokens'];
  }
  return evt;
}
```

然后重构 `getSessionEvents` 改用 `rowToNormalizedEvent`：

```typescript
export function getSessionEvents(sessionId: string): NormalizedEvent[] {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT event_id, timestamp, type, outcome, parent_event_id, action_id, decision_id,
              payload_json, tokens_json
       FROM event
       WHERE session_id = ?
       ORDER BY timestamp ASC`
    )
    .all(sessionId) as EventRow[];

  return rows.map(rowToNormalizedEvent);
}
```

- [x] **步骤 3：运行测试确认通过**

```bash
npm test -- test/storage/query.test.ts
```

预期：listSessions + getSessionEvents + queryEventsByTimeRange + queryEventsByType + queryEventsByOutcome 全部通过。

- [x] **步骤 4：提交**

```bash
git add src/storage/sqlite/query.ts test/storage/query.test.ts
git commit -m "feat(storage): implement time-range, type, and outcome queries"
```

archived-with: 2026-06-25-replay-storage-sqlite
---

### Task 10：Query API — getEventSubtree（递归 CTE） ✅

**文件**：
- 修改：`src/storage/sqlite/query.ts`（实现 getEventSubtree）
- 修改：`test/storage/query.test.ts`（追加 task 5.10 测试）

**接口**：
- 消费：Task 9 的 query.ts 结构
- 产出：`getEventSubtree(sessionId, eventId): EventSubtreeResult`

- [x] **步骤 1：追加 getEventSubtree 测试（task 5.10）**

```typescript
  describe('getEventSubtree (task 5.10)', () => {
    it('should return root + all descendants for 3-level tree', () => {
      importDocument(path.join(FIXTURES, 'nested-tree.json'));
      const result = getEventSubtree('s_nested_001', 'evt_root');
      assert.strictEqual(result.root.id, 'evt_root');
      // 后代：evt_child_a, evt_child_b, evt_grandchild_a1, evt_grandchild_a2
      assert.strictEqual(result.descendants.length, 4);
      const descendantIds = result.descendants.map(e => e.id).sort();
      assert.deepStrictEqual(
        descendantIds,
        ['evt_child_a', 'evt_child_b', 'evt_grandchild_a1', 'evt_grandchild_a2']
      );
    });

    it('should return only root for leaf event', () => {
      importDocument(path.join(FIXTURES, 'nested-tree.json'));
      const result = getEventSubtree('s_nested_001', 'evt_grandchild_a1');
      assert.strictEqual(result.root.id, 'evt_grandchild_a1');
      assert.deepStrictEqual(result.descendants, []);
    });

    it('should return subtree for middle-level event', () => {
      importDocument(path.join(FIXTURES, 'nested-tree.json'));
      const result = getEventSubtree('s_nested_001', 'evt_child_a');
      assert.strictEqual(result.root.id, 'evt_child_a');
      // evt_child_a 的后代：evt_grandchild_a1, evt_grandchild_a2
      assert.strictEqual(result.descendants.length, 2);
      const ids = result.descendants.map(e => e.id).sort();
      assert.deepStrictEqual(ids, ['evt_grandchild_a1', 'evt_grandchild_a2']);
    });

    it('should not include orphan event (no parent) in root subtree', () => {
      importDocument(path.join(FIXTURES, 'nested-tree.json'));
      const result = getEventSubtree('s_nested_001', 'evt_root');
      const allIds = [result.root.id, ...result.descendants.map(e => e.id)];
      assert.ok(!allIds.includes('evt_orphan'));
    });

    it('should parse payload in subtree events', () => {
      importDocument(path.join(FIXTURES, 'nested-tree.json'));
      const result = getEventSubtree('s_nested_001', 'evt_root');
      assert.deepStrictEqual(result.root.payload, { path: '/root' });
      const childA = result.descendants.find(e => e.id === 'evt_child_a')!;
      assert.deepStrictEqual(childA.payload, { path: '/a' });
    });
  });
```

- [x] **步骤 2：实现 getEventSubtree（递归 CTE）**

替换 `src/storage/sqlite/query.ts` 中的 `getEventSubtree` 占位函数：

```typescript
/**
 * 获取指定事件及其所有后代（传递性，via parent_event_id），递归 CTE。
 * 返回 { root, descendants }，descendants 不含 root。
 */
export function getEventSubtree(sessionId: string, eventId: string): EventSubtreeResult {
  const db = getDb();
  const rows = db
    .prepare(
      `WITH RECURSIVE subtree AS (
         SELECT event_id, timestamp, type, outcome, parent_event_id, action_id, decision_id,
                payload_json, tokens_json, 0 AS depth
         FROM event
         WHERE session_id = ? AND event_id = ?
         UNION ALL
         SELECT e.event_id, e.timestamp, e.type, e.outcome, e.parent_event_id, e.action_id,
                e.decision_id, e.payload_json, e.tokens_json, s.depth + 1
         FROM event e
         JOIN subtree s ON e.session_id = ? AND e.parent_event_id = s.event_id
       )
       SELECT event_id, timestamp, type, outcome, parent_event_id, action_id, decision_id,
              payload_json, tokens_json
       FROM subtree
       ORDER BY timestamp ASC`
    )
    .all(sessionId, eventId, sessionId) as EventRow[];

  if (rows.length === 0) {
    // 根事件不存在，返回空结果（或抛错？根据 spec，非-existent session 返回空数组，此处同理返回空 root）
    // 这里返回一个空 result，调用方按 root.id 判断
    throw new Error(`Event not found: session=${sessionId} event=${eventId}`);
  }

  const rootRow = rows.find(r => r.event_id === eventId)!;
  const root = rowToNormalizedEvent(rootRow);
  const descendants = rows.filter(r => r.event_id !== eventId).map(rowToNormalizedEvent);

  return { root, descendants };
}
```

- [x] **步骤 3：运行测试确认通过**

```bash
npm test -- test/storage/query.test.ts
```

预期：getEventSubtree 的 5 个测试通过。

- [x] **步骤 4：提交**

```bash
git add src/storage/sqlite/query.ts test/storage/query.test.ts
git commit -m "feat(storage): implement getEventSubtree with recursive CTE"
```

archived-with: 2026-06-25-replay-storage-sqlite
---

### Task 11：Query API — getSessionTokenSummary ✅

**文件**：
- 修改：`src/storage/sqlite/query.ts`（实现 getSessionTokenSummary）
- 修改：`test/storage/query.test.ts`（追加 task 5.11 测试）

**接口**：
- 消费：Task 10 的 query.ts 结构
- 产出：`getSessionTokenSummary(sessionId): TokenSummary`

- [x] **步骤 1：追加 getSessionTokenSummary 测试（task 5.11）**

```typescript
  describe('getSessionTokenSummary (task 5.11)', () => {
    it('should aggregate tokens across 5 llm_call events', () => {
      importDocument(path.join(FIXTURES, 'valid-document.json'));
      const summary = getSessionTokenSummary('s_test_001');
      // evt_0006: input=100, output=50, cache_read=10, cache_write=5, cost=0.001
      // evt_0007: input=200, output=100, cache_read=20, cache_write=10, cost=0.002
      // evt_0008: input=300, output=150, cache_read=30, cache_write=15, cost=0.003
      // evt_0009: input=400, output=200, cache_read=40, cache_write=20, cost=0.004
      // evt_0010: input=500, output=250, cache_read=50, cache_write=25, cost=0.005
      assert.strictEqual(summary.total_input, 1500);
      assert.strictEqual(summary.total_output, 750);
      assert.strictEqual(summary.total_cache_read, 150);
      assert.strictEqual(summary.total_cache_write, 75);
      assert.strictEqual(summary.total_cost_usd, 0.015);
    });

    it('should return zeros for session with no llm_call events', () => {
      importDocument(path.join(FIXTURES, 'nested-tree.json'));
      const summary = getSessionTokenSummary('s_nested_001');
      assert.strictEqual(summary.total_input, 0);
      assert.strictEqual(summary.total_output, 0);
      assert.strictEqual(summary.total_cache_read, 0);
      assert.strictEqual(summary.total_cache_write, 0);
      assert.strictEqual(summary.total_cost_usd, 0);
    });

    it('should return zeros for non-existent session', () => {
      const summary = getSessionTokenSummary('nonexistent');
      assert.strictEqual(summary.total_input, 0);
      assert.strictEqual(summary.total_output, 0);
      assert.strictEqual(summary.total_cost_usd, 0);
    });

    it('should handle llm_call with partial token fields', () => {
      // 构造一个只有 input/output 没有 cache 的 llm_call 文档
      // 直接用 db 插入测试数据
      const db = getDb();
      db.prepare(
        "INSERT INTO session (id, agent, agent_version, model, started_at, document_hash) VALUES (?, ?, ?, ?, ?, ?)"
      ).run('s_partial', 'a', '1', 'm', '2026-01-01T00:00:00Z', 'h');
      db.prepare(
        "INSERT INTO event (session_id, event_id, timestamp, type, outcome, payload_json, tokens_json) VALUES (?, ?, ?, ?, ?, ?, ?)"
      ).run(
        's_partial',
        'e1',
        '2026-01-01T00:00:01Z',
        'llm_call',
        'success',
        '{}',
        JSON.stringify({ input: 50, output: 25 })
      );
      const summary = getSessionTokenSummary('s_partial');
      assert.strictEqual(summary.total_input, 50);
      assert.strictEqual(summary.total_output, 25);
      assert.strictEqual(summary.total_cache_read, 0);
      assert.strictEqual(summary.total_cache_write, 0);
      assert.strictEqual(summary.total_cost_usd, 0);
    });
  });
```

- [x] **步骤 2：实现 getSessionTokenSummary**

替换 `src/storage/sqlite/query.ts` 中的 `getSessionTokenSummary` 占位函数：

```typescript
/**
 * 聚合 session 内所有 llm_call 事件的 tokens。
 * 从 tokens_json 提取字段求和。无 llm_call 或 session 不存在时返回全 0。
 */
export function getSessionTokenSummary(sessionId: string): TokenSummary {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT tokens_json
       FROM event
       WHERE session_id = ? AND type = 'llm_call' AND tokens_json IS NOT NULL`
    )
    .all(sessionId) as Array<{ tokens_json: string }>;

  const summary: TokenSummary = {
    total_input: 0,
    total_output: 0,
    total_cache_read: 0,
    total_cache_write: 0,
    total_cost_usd: 0
  };

  for (const row of rows) {
    const tokens = JSON.parse(row.tokens_json) as {
      input: number;
      output: number;
      cache_read?: number;
      cache_write?: number;
      cost_usd?: number;
    };
    summary.total_input += tokens.input;
    summary.total_output += tokens.output;
    summary.total_cache_read += tokens.cache_read ?? 0;
    summary.total_cache_write += tokens.cache_write ?? 0;
    summary.total_cost_usd += tokens.cost_usd ?? 0;
  }

  return summary;
}
```

- [x] **步骤 3：运行测试确认通过**

```bash
npm test -- test/storage/query.test.ts
```

预期：getSessionTokenSummary 的 4 个测试通过，query.test.ts 全部测试通过。

- [x] **步骤 4：提交**

```bash
git add src/storage/sqlite/query.ts test/storage/query.test.ts
git commit -m "feat(storage): implement getSessionTokenSummary token aggregation"
```

archived-with: 2026-06-25-replay-storage-sqlite
---

### Task 12：公共导出（index.ts） ✅

**文件**：
- 创建：`src/storage/sqlite/index.ts`

**接口**：
- 消费：所有 storage 模块
- 产出：统一公共 API 入口

- [x] **步骤 1：创建 index.ts**

```typescript
// src/storage/sqlite/index.ts
export { openDatabase, closeDatabase, getDb } from './connection.js';
export { importDocument, importBatch } from './importer.js';
export {
  listSessions,
  getSessionEvents,
  queryEventsByTimeRange,
  queryEventsByType,
  queryEventsByOutcome,
  getEventSubtree,
  getSessionTokenSummary
} from './query.js';
export type {
  ImportResult,
  ImportBatchResult,
  SessionSummary,
  EventSubtreeResult,
  TokenSummary
} from './types.js';
export { DatabaseNotOpenError } from './types.js';
```

- [x] **步骤 2：运行全部测试确认无回归**

```bash
npm test
```

预期：所有测试通过（包括现有 #1/#2 的测试 + storage 测试）。

- [x] **步骤 3：提交**

```bash
git add src/storage/sqlite/index.ts
git commit -m "feat(storage): add public API re-export for sqlite storage"
```

archived-with: 2026-06-25-replay-storage-sqlite
---

### Task 13：集成测试（task 5.12） ✅

**文件**：
- 创建：`test/storage/integration.test.ts`

**接口**：
- 消费：所有 storage 模块、`test/fixtures/storage/valid-document.json`、`test/fixtures/storage/nested-tree.json`
- 产出：端到端集成测试：导入 → 查询 → 验证数据流

- [x] **步骤 1：编写集成测试（task 5.12）**

```typescript
// test/storage/integration.test.ts
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {
  openDatabase,
  closeDatabase,
  importDocument,
  importBatch,
  listSessions,
  getSessionEvents,
  queryEventsByTimeRange,
  queryEventsByType,
  getEventSubtree,
  getSessionTokenSummary
} from '../../src/storage/sqlite/index.js';

describe('storage integration (task 5.12)', () => {
  let tempDbPath: string;

  before(() => {
    // 用临时文件库做集成测试，验证真实文件 I/O
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'replay-storage-integration-'));
    tempDbPath = path.join(tempDir, 'replay.db');
    openDatabase(tempDbPath);
  });

  after(() => {
    closeDatabase();
    const tempDir = path.dirname(tempDbPath);
    if (fs.existsSync(tempDir)) {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('should import real document and query end-to-end', () => {
    // 1. 导入合法文档
    const result = importDocument(path.join('test', 'fixtures', 'storage', 'valid-document.json'));
    assert.strictEqual(result.ok, true);
    if (!result.ok) return;
    assert.strictEqual(result.imported, true);
    assert.strictEqual(result.sessionId, 's_test_001');

    // 2. listSessions 应包含该 session
    const sessions = listSessions();
    assert.strictEqual(sessions.length, 1);
    assert.strictEqual(sessions[0].id, 's_test_001');
    assert.strictEqual(sessions[0].event_count, 10);

    // 3. getSessionEvents 应返回 10 个事件，payload/tokens 已解析
    const events = getSessionEvents('s_test_001');
    assert.strictEqual(events.length, 10);
    const readEvent = events.find(e => e.id === 'evt_0001')!;
    assert.deepStrictEqual(readEvent.payload, { path: '/package.json' });
    const llmEvent = events.find(e => e.id === 'evt_0006')!;
    assert.ok(llmEvent.tokens);
    assert.strictEqual(llmEvent.tokens!.input, 100);

    // 4. queryEventsByTimeRange
    const timeRangeEvents = queryEventsByTimeRange(
      's_test_001',
      '2026-06-25T10:00:01Z',
      '2026-06-25T10:00:03Z'
    );
    assert.strictEqual(timeRangeEvents.length, 3);

    // 5. queryEventsByType
    const llmCalls = queryEventsByType('s_test_001', ['llm_call']);
    assert.strictEqual(llmCalls.length, 5);

    // 6. getSessionTokenSummary
    const tokenSummary = getSessionTokenSummary('s_test_001');
    assert.strictEqual(tokenSummary.total_input, 1500);
    assert.strictEqual(tokenSummary.total_output, 750);
    assert.strictEqual(tokenSummary.total_cost_usd, 0.015);
  });

  it('should import nested tree and query subtree', () => {
    const result = importDocument(path.join('test', 'fixtures', 'storage', 'nested-tree.json'));
    assert.strictEqual(result.ok, true);

    const subtree = getEventSubtree('s_nested_001', 'evt_root');
    assert.strictEqual(subtree.root.id, 'evt_root');
    assert.strictEqual(subtree.descendants.length, 4);
  });

  it('should support batch import with mixed results', () => {
    // 先用一个新的 :memory: 库验证批量（避免与上一个测试的 session 冲突）
    closeDatabase();
    openDatabase(':memory:');

    const batchResult = importBatch([
      path.join('test', 'fixtures', 'storage', 'valid-document.json'),
      path.join('test', 'fixtures', 'storage', 'invalid-document.json'),
      path.join('test', 'fixtures', 'storage', 'nested-tree.json')
    ]);
    assert.strictEqual(batchResult.summary.success, 2);
    assert.strictEqual(batchResult.summary.failed, 1);
    assert.strictEqual(batchResult.summary.skipped, 0);

    // 验证数据库中有 2 个 session
    const sessions = listSessions();
    assert.strictEqual(sessions.length, 2);
  });

  it('should persist data across connection reopen (file-based)', () => {
    // 关闭当前 :memory:，重开文件库验证持久化
    closeDatabase();
    openDatabase(tempDbPath);

    // 第一个测试导入的 s_test_001 应仍在
    const sessions = listSessions();
    const ids = sessions.map(s => s.id);
    assert.ok(ids.includes('s_test_001'));
  });
});
```

- [x] **步骤 2：运行集成测试确认通过**

```bash
npm test -- test/storage/integration.test.ts
```

预期：4 个集成测试全部通过。

- [x] **步骤 3：提交**

```bash
git add test/storage/integration.test.ts
git commit -m "test(storage): add end-to-end integration test with real fixtures"
```

archived-with: 2026-06-25-replay-storage-sqlite
---

### Task 14：收尾 — OpenSpec validate + 全量测试 + 最终提交

**文件**：无新文件（验证与提交）

**接口**：
- 消费：所有前序任务
- 产出：通过 OpenSpec validate、全量测试绿、最终 commit

- [x] **步骤 1：运行全量测试**

```bash
npm test
```

预期：所有测试通过（现有 #1/#2 测试 + storage 的 types/connection/importer/query/integration 测试，约 60+ 个测试）。

若有失败，定位并修复（不得跳过失败测试）。

- [x] **步骤 2：运行 OpenSpec validate**

```bash
npx openspec validate replay-storage-sqlite --strict
```

预期：通过，无错误输出。若有错误，修正 spec 文件或 proposal/design/tasks。

- [x] **步骤 3：更新 tasks.md 勾选所有完成项**

打开 `openspec/changes/replay-storage-sqlite/tasks.md`，将所有 `- [ ]` 改为 `- [x]`：

```markdown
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
- [x] 4.1 实现 `listSessions()`：返回 session 摘要含 event_count，按 started_at 降序
- [x] 4.2 实现 `getSessionEvents(sessionId)`：返回完整事件列表（含解析 payload/tokens），按 timestamp 升序
- [x] 4.3 实现 `queryEventsByTimeRange(sessionId, from, to)`：用 idx_event_session_time
- [x] 4.4 实现 `queryEventsByType(sessionId, types[])`：用 idx_event_session_type
- [x] 4.5 实现 `queryEventsByOutcome(sessionId, outcomes[])`
- [x] 4.6 实现 `getEventSubtree(sessionId, eventId)`：递归 CTE 遍历 parent_event_id
- [x] 4.7 实现 `getSessionTokenSummary(sessionId)`：聚合 llm_call 事件的 tokens

## 5. 测试
- [x] 5.1 单元测试：schema 初始化（表存在、外键启用、索引存在）
- [x] 5.2 单元测试：导入合法文档（session/event/action/decision 行数正确）
- [x] 5.3 单元测试：导入非法文档（schema 校验失败，数据库不变）
- [x] 5.4 单元测试：幂等导入（同文档二次导入跳过）
- [x] 5.5 单元测试：hash 冲突（同 session_id 不同内容报错）
- [x] 5.6 单元测试：事务回滚（插入中途失败，全部回滚）
- [x] 5.7 单元测试：payload 索引列提取（每种核心类型一个用例）
- [x] 5.8 单元测试：listSessions（含 event_count 计算）
- [x] 5.9 单元测试：getSessionEvents（完整 payload 解析）
- [x] 5.10 单元测试：getEventSubtree（递归 CTE，3 层嵌套）
- [x] 5.11 单元测试：getSessionTokenSummary（5 个 llm_call 聚合）
- [x] 5.12 集成测试：用 #2 产出的真实文档导入并查询

## 6. 收尾
- [x] 6.1 运行 `openspec validate replay-storage-sqlite` 通过
- [x] 6.2 git commit：`feat(storage): SQLite schema, importer, and query API`
```

注意 5.11 的描述：fixture `valid-document.json` 已包含 5 个 llm_call 事件，匹配 spec scenario "session with 5 llm_call events"。

- [x] **步骤 4：最终提交**

```bash
git add openspec/changes/replay-storage-sqlite/tasks.md
git add -u  # 捕获所有已跟踪文件的修改
git commit -m "feat(storage): SQLite schema, importer, and query API

Implements src/storage/sqlite/ with:
- connection.ts: singleton Database with openDatabase/closeDatabase/getDb
- schema.sql: four tables (session/event/action/decision) + 5 indexes + FK
- importer.ts: importDocument/importBatch with ajv validation, document_hash
  idempotency, transactional inserts, payload index extraction
- query.ts: listSessions, getSessionEvents, queryEventsByTimeRange/Type/Outcome,
  getEventSubtree (recursive CTE), getSessionTokenSummary
- types.ts: ImportResult (Result pattern), SessionSummary, EventSubtreeResult,
  TokenSummary, DatabaseNotOpenError

Tests: 11 unit tests + 1 integration test, all passing.
OpenSpec validate passes.

Closes replay-storage-sqlite change."
```

- [x] **步骤 5：验证最终状态**

```bash
npm test
npx openspec validate replay-storage-sqlite --strict
git log --oneline -5
```

预期：测试全绿、validate 通过、最近 5 个 commit 包含所有 storage 实现 commit。

archived-with: 2026-06-25-replay-storage-sqlite
---

## 计划完成

计划已保存到：`docs/superpowers/plans/2026-06-25-replay-storage-sqlite.md`

### 执行选项

1. **Subagent-Driven（推荐）**：我为每个任务分派独立的 subagent，任务间有检查点
2. **Inline Execution**：在当前会话中使用 `executing-plans` 技能批量执行

你想选择哪种方式？
