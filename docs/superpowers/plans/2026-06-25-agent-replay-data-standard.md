---
change: agent-replay-data-standard
design-doc: docs/superpowers/specs/2026-06-25-agent-replay-data-standard-design.md
base-ref: 466f6495ca0ddef82351ae1d012898f89a85d601
archived-with: 2026-06-24-agent-replay-data-standard
---

# Agent Replay Data Standard 实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 产出 `agent-replay.json` v0.1.0 数据标准——8 个核心事件 payload schema + 顶层 schema + 三层校验器（结构/引用/tokens）+ 3 样例文档 + 11 负面用例 + 人类可读文档 + README，纯 schema/文档/测试产物，无运行时代码。

**Architecture:** 三层校验架构：JSON Schema（ajv draft-07）负责结构校验；`validateReferential(doc)` 负责跨文档引用完整性与 parent_event_id 循环检测；`validateTokensPlacement(doc)` 负责 tokens 仅出现在 llm_call 事件上。`validateDocument(doc)` 组合三层全部执行（非短路），返回 `ValidationError[]`（空=有效）。每核心类型独立 payload schema 文件，顶层 schema 用 oneOf 按 type 分支 $ref。

**Tech Stack:** Node 20+（实测 v24.12.0）、TypeScript（tsx 直跑）、node:test + node:assert、ajv 8.x（draft-07）、ajv-formats 3.x（ISO 8601）。

**Design Doc:** `docs/superpowers/specs/2026-06-25-agent-replay-data-standard-design.md`

**Canonical Specs（实现必须符合）:**
- `openspec/changes/agent-replay-data-standard/specs/agent-replay-schema/spec.md`
- `openspec/changes/agent-replay-data-standard/specs/replay-event-types/spec.md`
- `openspec/changes/agent-replay-data-standard/specs/replay-aggregation-model/spec.md`

## Global Constraints

- **schema_version** 必须使用 semver 正则 `^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$`（draft-07 pattern），v0.1.0 文档固定写 `"0.1.0"`
- **JSON Schema 版本**：所有 schema 文件使用 `$schema: "http://json-schema.org/draft-07/schema#"`
- **$id 命名空间**：顶层 schema `$id = "https://agent-replay.org/schemas/0.1.0/agent-replay.schema.json"`；payload schema `$id = "https://agent-replay.org/schemas/0.1.0/events/<type>.schema.json"`
- **事件 ID 会话内唯一**：schema 不强制全局 UUID；重复 id 由 `validateReferential` 检测
- **扩展类型格式**：`^ext:[a-z0-9-]+:[a-z0-9-]+$`（三段式，小写 kebab-case）
- **tokens 放置**：envelope 中 tokens 为 optional object（schema 层不区分 type）；"仅 llm_call 有 tokens"由 `validateTokensPlacement` 校验器负责
- **三层校验全部执行**（非短路），返回所有错误
- **测试栈**：Node 内置 `node --test test/`，无 Jest/Vitest；TypeScript 用 tsx loader 运行
- **依赖**：`ajv@^8.17.0`、`ajv-formats@^3.0.1`、`tsx@^4.19.0`、`typescript@^5.5.0` 均为 devDependencies
- **产物语言**：所有文档中文为主、代码与字段名英文；README 可双语但中文优先
- **不写运行时代码**：本 change 仅产出 schema/校验器/测试/文档；adapter 实现在 change #2

## 文件结构总览

```
schemas/
├── agent-replay.schema.json          # 顶层 schema：顶层字段 + session + event envelope + oneOf type 分支
└── events/
    ├── read_file.schema.json
    ├── edit_file.schema.json
    ├── search_code.schema.json
    ├── run_test.schema.json
    ├── open_browser.schema.json
    ├── call_api.schema.json
    ├── llm_call.schema.json
    └── decision.schema.json

src/validator/
├── index.ts                          # validateDocument(doc) = ajv + referential + tokensPlacement
├── referential.ts                    # validateReferential(doc): ValidationError[]
├── tokens-placement.ts               # validateTokensPlacement(doc): ValidationError[]
├── schema-loader.ts                  # 加载顶层 + 8 payload schema 到 ajv 实例
└── types.ts                          # ValidationError, AgentReplayDocument 类型

examples/
├── minimal-session.json
├── claude-code-session.json
└── extension-event.json

test/
├── schema-loading.test.ts            # 断言 8 payload + 顶层 schema 加载、$ref 解析无误
├── referential.test.ts               # 循环、孤儿引用、重复 id
├── tokens-placement.test.ts          # llm_call 有/缺 tokens、非 llm_call 带 tokens
├── validate-examples.test.ts         # 3 样例通过三层校验
├── negative-cases.test.ts            # 11 负面文件遍历，断言校验失败
└── fixtures/
    └── invalid/
        ├── duplicate-event-id.json
        ├── orphan-action-id.json
        ├── orphan-decision-id.json
        ├── orphan-parent-event-id.json
        ├── orphan-event-id-in-action.json
        ├── circular-parent.json
        ├── llm-call-missing-tokens.json
        ├── non-llm-call-with-tokens.json
        ├── malformed-ext-type.json
        ├── unknown-core-type.json
        └── missing-required-payload-field.json

docs/
└── data-standard.md                  # 人类可读规范

README.md
package.json
tsconfig.json
```

archived-with: 2026-06-24-agent-replay-data-standard
---

## Task 1: 项目脚手架与依赖

**Files:**
- Create: `package.json`
- Create: `tsconfig.json`
- Create: `src/validator/types.ts`

**Interfaces:**
- Consumes: 无（首个任务）
- Produces: `package.json`（含 ajv/ajv-formats/tsx/typescript devDeps + test 脚本）、`tsconfig.json`（ES2022、module ESNext、strict）、`ValidationError` 与 `AgentReplayDocument` 类型定义供后续任务引用

- [x] **Step 1: 创建 `package.json`**

```json
{
  "name": "agent-replay",
  "version": "0.1.0",
  "private": true,
  "description": "Agent Replay data standard — OpenTelemetry for AI Agents",
  "type": "module",
  "scripts": {
    "test": "node --test --import tsx test/"
  },
  "devDependencies": {
    "ajv": "^8.17.0",
    "ajv-formats": "^3.0.1",
    "tsx": "^4.19.0",
    "typescript": "^5.5.0",
    "@types/node": "^20.14.0"
  }
}
```

- [x] **Step 2: 创建 `tsconfig.json`**

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "Bundler",
    "strict": true,
    "esModuleInterop": true,
    "skipLibCheck": true,
    "forceConsistentCasingInFileNames": true,
    "resolveJsonModule": true,
    "noEmit": true,
    "lib": ["ES2022"],
    "types": ["node"]
  },
  "include": ["src/**/*.ts", "test/**/*.ts"]
}
```

- [x] **Step 3: 安装依赖**

Run: `npm install`
Expected: node_modules 创建，package-lock.json 更新，ajv/ajv-formats/tsx/typescript 安装成功

- [x] **Step 4: 创建 `src/validator/types.ts`**

```typescript
/**
 * 校验错误类型。code 用于测试断言匹配预期错误类型。
 */
export interface ValidationError {
  /** 错误码，用于测试断言。枚举值见下方 ErrorCode 常量。 */
  code: string;
  /** 人类可读错误信息。 */
  message: string;
  /** 错误发生的 JSON 指针路径，如 "/events/0"。 */
  path: string;
}

/**
 * 错误码常量。校验器返回的 ValidationError.code 必须是这些值之一。
 */
export const ErrorCode = {
  // 结构校验（来自 ajv）
  SCHEMA_VIOLATION: 'SCHEMA_VIOLATION',
  // 引用完整性
  DUPLICATE_EVENT_ID: 'DUPLICATE_EVENT_ID',
  ORPHAN_ACTION_ID: 'ORPHAN_ACTION_ID',
  ORPHAN_DECISION_ID: 'ORPHAN_DECISION_ID',
  ORPHAN_PARENT_EVENT_ID: 'ORPHAN_PARENT_EVENT_ID',
  ORPHAN_EVENT_ID_IN_ACTION: 'ORPHAN_EVENT_ID_IN_ACTION',
  CIRCULAR_PARENT: 'CIRCULAR_PARENT',
  // tokens 放置
  LLM_CALL_MISSING_TOKENS: 'LLM_CALL_MISSING_TOKENS',
  NON_LLM_CALL_WITH_TOKENS: 'NON_LLM_CALL_WITH_TOKENS',
} as const;

/**
 * Agent Replay 文档的最小类型（结构校验后的形状）。校验器接受 unknown，
 * 此类型仅用于内部消费文档字段时的类型提示。
 */
export interface AgentReplayDocument {
  schema_version: string;
  session: {
    id: string;
    agent: string;
    agent_version: string;
    model: string;
    started_at: string;
    ended_at?: string;
    goal?: string;
  };
  events: Array<Record<string, unknown>>;
  actions?: Array<{
    id: string;
    type: string;
    event_ids: string[];
    decision_id?: string;
  }>;
  decisions?: Array<{
    id: string;
    chosen: string;
    rejected?: string[];
    rationale?: string;
    timestamp?: string;
  }>;
}
```

- [x] **Step 5: 验证 TypeScript 编译通过**

Run: `npx tsc --noEmit`
Expected: 无错误输出（exit code 0）

- [x] **Step 6: Commit**

```bash
git add package.json package-lock.json tsconfig.json src/validator/types.ts
git commit -m "feat(data-standard): scaffold project with ajv, tsx, and ValidationError types"
```

archived-with: 2026-06-24-agent-replay-data-standard
---

## Task 2: 8 个核心事件 payload schema

**Files:**
- Create: `schemas/events/read_file.schema.json`
- Create: `schemas/events/edit_file.schema.json`
- Create: `schemas/events/search_code.schema.json`
- Create: `schemas/events/run_test.schema.json`
- Create: `schemas/events/open_browser.schema.json`
- Create: `schemas/events/call_api.schema.json`
- Create: `schemas/events/llm_call.schema.json`
- Create: `schemas/events/decision.schema.json`

**Interfaces:**
- Consumes: 无
- Produces: 8 个 payload schema 文件，每个注册 `$id` 供顶层 schema `$ref` 解析。字段定义严格对应 `specs/replay-event-types/spec.md` 的 "Core payload schemas" requirement。

- [x] **Step 1: 创建 `schemas/events/read_file.schema.json`**

```json
{
  "$id": "https://agent-replay.org/schemas/0.1.0/events/read_file.schema.json",
  "$schema": "http://json-schema.org/draft-07/schema#",
  "title": "read_file payload",
  "type": "object",
  "required": ["path"],
  "properties": {
    "path": { "type": "string", "description": "Absolute or workspace-relative file path read by the agent." },
    "bytes": { "type": "integer", "minimum": 0, "description": "Bytes read, if known." }
  },
  "additionalProperties": false
}
```

- [x] **Step 2: 创建 `schemas/events/edit_file.schema.json`**

```json
{
  "$id": "https://agent-replay.org/schemas/0.1.0/events/edit_file.schema.json",
  "$schema": "http://json-schema.org/draft-07/schema#",
  "title": "edit_file payload",
  "type": "object",
  "required": ["path", "diff"],
  "properties": {
    "path": { "type": "string", "description": "File path modified." },
    "diff": { "type": "string", "description": "Unified diff or similar patch representation." },
    "bytes_added": { "type": "integer", "minimum": 0 },
    "bytes_removed": { "type": "integer", "minimum": 0 }
  },
  "additionalProperties": false
}
```

- [x] **Step 3: 创建 `schemas/events/search_code.schema.json`**

```json
{
  "$id": "https://agent-replay.org/schemas/0.1.0/events/search_code.schema.json",
  "$schema": "http://json-schema.org/draft-07/schema#",
  "title": "search_code payload",
  "type": "object",
  "required": ["query"],
  "properties": {
    "query": { "type": "string", "description": "Search query or pattern." },
    "scope": { "type": "string", "description": "Scope of the search (glob, directory, etc.)." },
    "match_count": { "type": "integer", "minimum": 0 }
  },
  "additionalProperties": false
}
```

- [x] **Step 4: 创建 `schemas/events/run_test.schema.json`**

```json
{
  "$id": "https://agent-replay.org/schemas/0.1.0/events/run_test.schema.json",
  "$schema": "http://json-schema.org/draft-07/schema#",
  "title": "run_test payload",
  "type": "object",
  "required": ["command", "exit_code"],
  "properties": {
    "command": { "type": "string", "description": "Test command executed." },
    "exit_code": { "type": "integer" },
    "duration_ms": { "type": "integer", "minimum": 0 }
  },
  "additionalProperties": false
}
```

- [x] **Step 5: 创建 `schemas/events/open_browser.schema.json`**

```json
{
  "$id": "https://agent-replay.org/schemas/0.1.0/events/open_browser.schema.json",
  "$schema": "http://json-schema.org/draft-07/schema#",
  "title": "open_browser payload",
  "type": "object",
  "required": ["url"],
  "properties": {
    "url": { "type": "string", "format": "uri", "description": "URL opened." },
    "purpose": { "type": "string", "description": "Why the browser was opened." }
  },
  "additionalProperties": false
}
```

- [x] **Step 6: 创建 `schemas/events/call_api.schema.json`**

```json
{
  "$id": "https://agent-replay.org/schemas/0.1.0/events/call_api.schema.json",
  "$schema": "http://json-schema.org/draft-07/schema#",
  "title": "call_api payload",
  "type": "object",
  "required": ["endpoint", "method"],
  "properties": {
    "endpoint": { "type": "string", "description": "API endpoint URL or identifier." },
    "method": { "type": "string", "description": "HTTP method (GET, POST, etc.)." },
    "status_code": { "type": "integer" },
    "duration_ms": { "type": "integer", "minimum": 0 }
  },
  "additionalProperties": false
}
```

- [x] **Step 7: 创建 `schemas/events/llm_call.schema.json`**

```json
{
  "$id": "https://agent-replay.org/schemas/0.1.0/events/llm_call.schema.json",
  "$schema": "http://json-schema.org/draft-07/schema#",
  "title": "llm_call payload",
  "type": "object",
  "properties": {
    "messages_count": { "type": "integer", "minimum": 0, "description": "Number of messages in the LLM call." }
  },
  "additionalProperties": false,
  "description": "Token data rides in the envelope `tokens` field, enforced by validateTokensPlacement."
}
```

- [x] **Step 8: 创建 `schemas/events/decision.schema.json`**

```json
{
  "$id": "https://agent-replay.org/schemas/0.1.0/events/decision.schema.json",
  "$schema": "http://json-schema.org/draft-07/schema#",
  "title": "decision payload",
  "type": "object",
  "required": ["chosen"],
  "properties": {
    "chosen": { "type": "string", "description": "The option or path selected." },
    "rejected": { "type": "array", "items": { "type": "string" }, "description": "Options considered but not chosen." },
    "rationale": { "type": "string", "description": "Free-text reasoning." }
  },
  "additionalProperties": false
}
```

- [x] **Step 9: 验证所有 8 个文件是合法 JSON**

Run: `node -e "for (const t of ['read_file','edit_file','search_code','run_test','open_browser','call_api','llm_call','decision']) { JSON.parse(require('fs').readFileSync('schemas/events/'+t+'.schema.json','utf8')); console.log(t+' OK'); }"`
Expected: 8 行 `<type> OK`，无错误

- [x] **Step 10: Commit**

```bash
git add schemas/events/
git commit -m "feat(data-standard): add 8 core event payload schemas"
```

archived-with: 2026-06-24-agent-replay-data-standard
---

## Task 3: 顶层 JSON Schema

**Files:**
- Create: `schemas/agent-replay.schema.json`

**Interfaces:**
- Consumes: 8 个 payload schema 的 `$id`（Task 2 产出）
- Produces: 顶层 schema，含顶层字段定义、session 定义、event envelope 定义、oneOf type 分支（8 核心 + 1 扩展）、action/decision 定义。`schema-loader.ts`（Task 4）将加载此文件 + 8 payload schema 到 ajv。

**关键设计**（来自 Design Doc "顶层 schema 的 type 分支"）：
- event 用 `oneOf` 包含 8 个核心分支（每个 `type.const = "<type>"` + `payload.$ref`）+ 1 个扩展分支（`type.pattern = "^ext:..."`，`payload` freeform）
- envelope 字段（id/timestamp/type/outcome）对所有分支 required；payload 对核心分支 required，对扩展分支 optional
- action_id/decision_id/parent_event_id/tokens 为 optional（envelope 共用）
- `schema_version` 用 semver pattern
- `actions`/`decisions` 为 optional 数组

- [x] **Step 1: 创建 `schemas/agent-replay.schema.json`**

```json
{
  "$id": "https://agent-replay.org/schemas/0.1.0/agent-replay.schema.json",
  "$schema": "http://json-schema.org/draft-07/schema#",
  "title": "Agent Replay Document v0.1.0",
  "type": "object",
  "required": ["schema_version", "session", "events"],
  "properties": {
    "schema_version": {
      "type": "string",
      "pattern": "^(0|[1-9]\\d*)\\.(0|[1-9]\\d*)\\.(0|[1-9]\\d*)$",
      "description": "Semver version of the data standard this document conforms to."
    },
    "session": { "$ref": "#/definitions/session" },
    "events": {
      "type": "array",
      "minItems": 1,
      "items": { "$ref": "#/definitions/event" }
    },
    "actions": {
      "type": "array",
      "items": { "$ref": "#/definitions/action" }
    },
    "decisions": {
      "type": "array",
      "items": { "$ref": "#/definitions/decision" }
    }
  },
  "additionalProperties": false,
  "definitions": {
    "session": {
      "type": "object",
      "required": ["id", "agent", "agent_version", "model", "started_at"],
      "properties": {
        "id": { "type": "string" },
        "agent": { "type": "string", "description": "Adapter identifier, e.g. claude-code." },
        "agent_version": { "type": "string" },
        "model": { "type": "string" },
        "started_at": { "type": "string", "format": "date-time" },
        "ended_at": { "type": "string", "format": "date-time" },
        "goal": { "type": "string" }
      },
      "additionalProperties": false
    },
    "event": {
      "oneOf": [
        { "$ref": "#/definitions/coreEvent/read_file" },
        { "$ref": "#/definitions/coreEvent/edit_file" },
        { "$ref": "#/definitions/coreEvent/search_code" },
        { "$ref": "#/definitions/coreEvent/run_test" },
        { "$ref": "#/definitions/coreEvent/open_browser" },
        { "$ref": "#/definitions/coreEvent/call_api" },
        { "$ref": "#/definitions/coreEvent/llm_call" },
        { "$ref": "#/definitions/coreEvent/decision" },
        { "$ref": "#/definitions/extensionEvent" }
      ]
    },
    "envelopeFields": {
      "type": "object",
      "properties": {
        "id": { "type": "string" },
        "timestamp": { "type": "string", "format": "date-time" },
        "outcome": { "type": "string", "enum": ["success", "failure", "cancelled"] },
        "action_id": { "type": "string" },
        "decision_id": { "type": "string" },
        "parent_event_id": { "type": "string" },
        "tokens": {
          "type": "object",
          "required": ["input", "output"],
          "properties": {
            "input": { "type": "integer", "minimum": 0 },
            "output": { "type": "integer", "minimum": 0 },
            "cache_read": { "type": "integer", "minimum": 0 },
            "cache_write": { "type": "integer", "minimum": 0 },
            "cost_usd": { "type": "number", "minimum": 0 }
          },
          "additionalProperties": false
        }
      }
    },
    "coreEvent/read_file": {
      "type": "object",
      "required": ["id", "timestamp", "type", "outcome", "payload"],
      "properties": {
        "type": { "const": "read_file" },
        "payload": { "$ref": "https://agent-replay.org/schemas/0.1.0/events/read_file.schema.json" },
        "id": { "type": "string" },
        "timestamp": { "type": "string", "format": "date-time" },
        "outcome": { "type": "string", "enum": ["success", "failure", "cancelled"] },
        "action_id": { "type": "string" },
        "decision_id": { "type": "string" },
        "parent_event_id": { "type": "string" },
        "tokens": {
          "type": "object",
          "required": ["input", "output"],
          "properties": {
            "input": { "type": "integer", "minimum": 0 },
            "output": { "type": "integer", "minimum": 0 },
            "cache_read": { "type": "integer", "minimum": 0 },
            "cache_write": { "type": "integer", "minimum": 0 },
            "cost_usd": { "type": "number", "minimum": 0 }
          },
          "additionalProperties": false
        }
      },
      "additionalProperties": false
    },
    "coreEvent/edit_file": {
      "type": "object",
      "required": ["id", "timestamp", "type", "outcome", "payload"],
      "properties": {
        "type": { "const": "edit_file" },
        "payload": { "$ref": "https://agent-replay.org/schemas/0.1.0/events/edit_file.schema.json" },
        "id": { "type": "string" },
        "timestamp": { "type": "string", "format": "date-time" },
        "outcome": { "type": "string", "enum": ["success", "failure", "cancelled"] },
        "action_id": { "type": "string" },
        "decision_id": { "type": "string" },
        "parent_event_id": { "type": "string" },
        "tokens": {
          "type": "object",
          "required": ["input", "output"],
          "properties": {
            "input": { "type": "integer", "minimum": 0 },
            "output": { "type": "integer", "minimum": 0 },
            "cache_read": { "type": "integer", "minimum": 0 },
            "cache_write": { "type": "integer", "minimum": 0 },
            "cost_usd": { "type": "number", "minimum": 0 }
          },
          "additionalProperties": false
        }
      },
      "additionalProperties": false
    },
    "coreEvent/search_code": {
      "type": "object",
      "required": ["id", "timestamp", "type", "outcome", "payload"],
      "properties": {
        "type": { "const": "search_code" },
        "payload": { "$ref": "https://agent-replay.org/schemas/0.1.0/events/search_code.schema.json" },
        "id": { "type": "string" },
        "timestamp": { "type": "string", "format": "date-time" },
        "outcome": { "type": "string", "enum": ["success", "failure", "cancelled"] },
        "action_id": { "type": "string" },
        "decision_id": { "type": "string" },
        "parent_event_id": { "type": "string" },
        "tokens": {
          "type": "object",
          "required": ["input", "output"],
          "properties": {
            "input": { "type": "integer", "minimum": 0 },
            "output": { "type": "integer", "minimum": 0 },
            "cache_read": { "type": "integer", "minimum": 0 },
            "cache_write": { "type": "integer", "minimum": 0 },
            "cost_usd": { "type": "number", "minimum": 0 }
          },
          "additionalProperties": false
        }
      },
      "additionalProperties": false
    },
    "coreEvent/run_test": {
      "type": "object",
      "required": ["id", "timestamp", "type", "outcome", "payload"],
      "properties": {
        "type": { "const": "run_test" },
        "payload": { "$ref": "https://agent-replay.org/schemas/0.1.0/events/run_test.schema.json" },
        "id": { "type": "string" },
        "timestamp": { "type": "string", "format": "date-time" },
        "outcome": { "type": "string", "enum": ["success", "failure", "cancelled"] },
        "action_id": { "type": "string" },
        "decision_id": { "type": "string" },
        "parent_event_id": { "type": "string" },
        "tokens": {
          "type": "object",
          "required": ["input", "output"],
          "properties": {
            "input": { "type": "integer", "minimum": 0 },
            "output": { "type": "integer", "minimum": 0 },
            "cache_read": { "type": "integer", "minimum": 0 },
            "cache_write": { "type": "integer", "minimum": 0 },
            "cost_usd": { "type": "number", "minimum": 0 }
          },
          "additionalProperties": false
        }
      },
      "additionalProperties": false
    },
    "coreEvent/open_browser": {
      "type": "object",
      "required": ["id", "timestamp", "type", "outcome", "payload"],
      "properties": {
        "type": { "const": "open_browser" },
        "payload": { "$ref": "https://agent-replay.org/schemas/0.1.0/events/open_browser.schema.json" },
        "id": { "type": "string" },
        "timestamp": { "type": "string", "format": "date-time" },
        "outcome": { "type": "string", "enum": ["success", "failure", "cancelled"] },
        "action_id": { "type": "string" },
        "decision_id": { "type": "string" },
        "parent_event_id": { "type": "string" },
        "tokens": {
          "type": "object",
          "required": ["input", "output"],
          "properties": {
            "input": { "type": "integer", "minimum": 0 },
            "output": { "type": "integer", "minimum": 0 },
            "cache_read": { "type": "integer", "minimum": 0 },
            "cache_write": { "type": "integer", "minimum": 0 },
            "cost_usd": { "type": "number", "minimum": 0 }
          },
          "additionalProperties": false
        }
      },
      "additionalProperties": false
    },
    "coreEvent/call_api": {
      "type": "object",
      "required": ["id", "timestamp", "type", "outcome", "payload"],
      "properties": {
        "type": { "const": "call_api" },
        "payload": { "$ref": "https://agent-replay.org/schemas/0.1.0/events/call_api.schema.json" },
        "id": { "type": "string" },
        "timestamp": { "type": "string", "format": "date-time" },
        "outcome": { "type": "string", "enum": ["success", "failure", "cancelled"] },
        "action_id": { "type": "string" },
        "decision_id": { "type": "string" },
        "parent_event_id": { "type": "string" },
        "tokens": {
          "type": "object",
          "required": ["input", "output"],
          "properties": {
            "input": { "type": "integer", "minimum": 0 },
            "output": { "type": "integer", "minimum": 0 },
            "cache_read": { "type": "integer", "minimum": 0 },
            "cache_write": { "type": "integer", "minimum": 0 },
            "cost_usd": { "type": "number", "minimum": 0 }
          },
          "additionalProperties": false
        }
      },
      "additionalProperties": false
    },
    "coreEvent/llm_call": {
      "type": "object",
      "required": ["id", "timestamp", "type", "outcome", "payload"],
      "properties": {
        "type": { "const": "llm_call" },
        "payload": { "$ref": "https://agent-replay.org/schemas/0.1.0/events/llm_call.schema.json" },
        "id": { "type": "string" },
        "timestamp": { "type": "string", "format": "date-time" },
        "outcome": { "type": "string", "enum": ["success", "failure", "cancelled"] },
        "action_id": { "type": "string" },
        "decision_id": { "type": "string" },
        "parent_event_id": { "type": "string" },
        "tokens": {
          "type": "object",
          "required": ["input", "output"],
          "properties": {
            "input": { "type": "integer", "minimum": 0 },
            "output": { "type": "integer", "minimum": 0 },
            "cache_read": { "type": "integer", "minimum": 0 },
            "cache_write": { "type": "integer", "minimum": 0 },
            "cost_usd": { "type": "number", "minimum": 0 }
          },
          "additionalProperties": false
        }
      },
      "additionalProperties": false
    },
    "coreEvent/decision": {
      "type": "object",
      "required": ["id", "timestamp", "type", "outcome", "payload"],
      "properties": {
        "type": { "const": "decision" },
        "payload": { "$ref": "https://agent-replay.org/schemas/0.1.0/events/decision.schema.json" },
        "id": { "type": "string" },
        "timestamp": { "type": "string", "format": "date-time" },
        "outcome": { "type": "string", "enum": ["success", "failure", "cancelled"] },
        "action_id": { "type": "string" },
        "decision_id": { "type": "string" },
        "parent_event_id": { "type": "string" },
        "tokens": {
          "type": "object",
          "required": ["input", "output"],
          "properties": {
            "input": { "type": "integer", "minimum": 0 },
            "output": { "type": "integer", "minimum": 0 },
            "cache_read": { "type": "integer", "minimum": 0 },
            "cache_write": { "type": "integer", "minimum": 0 },
            "cost_usd": { "type": "number", "minimum": 0 }
          },
          "additionalProperties": false
        }
      },
      "additionalProperties": false
    },
    "extensionEvent": {
      "type": "object",
      "required": ["id", "timestamp", "type", "outcome"],
      "properties": {
        "type": { "type": "string", "pattern": "^ext:[a-z0-9-]+:[a-z0-9-]+$" },
        "payload": { "type": "object", "additionalProperties": true },
        "payload_schema_ref": { "type": "string" },
        "id": { "type": "string" },
        "timestamp": { "type": "string", "format": "date-time" },
        "outcome": { "type": "string", "enum": ["success", "failure", "cancelled"] },
        "action_id": { "type": "string" },
        "decision_id": { "type": "string" },
        "parent_event_id": { "type": "string" },
        "tokens": {
          "type": "object",
          "required": ["input", "output"],
          "properties": {
            "input": { "type": "integer", "minimum": 0 },
            "output": { "type": "integer", "minimum": 0 },
            "cache_read": { "type": "integer", "minimum": 0 },
            "cache_write": { "type": "integer", "minimum": 0 },
            "cost_usd": { "type": "number", "minimum": 0 }
          },
          "additionalProperties": false
        }
      },
      "additionalProperties": false
    },
    "action": {
      "type": "object",
      "required": ["id", "type", "event_ids"],
      "properties": {
        "id": { "type": "string" },
        "type": { "type": "string", "description": "Action category, e.g. debug, implement, refactor, test." },
        "event_ids": { "type": "array", "minItems": 1, "items": { "type": "string" } },
        "decision_id": { "type": "string" }
      },
      "additionalProperties": false
    },
    "decision": {
      "type": "object",
      "required": ["id", "chosen"],
      "properties": {
        "id": { "type": "string" },
        "chosen": { "type": "string" },
        "rejected": { "type": "array", "items": { "type": "string" } },
        "rationale": { "type": "string" },
        "timestamp": { "type": "string", "format": "date-time" }
      },
      "additionalProperties": false
    }
  }
}
```

> **注**：`definitions.envelopeFields` 为占位定义，实际核心分支内联了完整 envelope 字段（draft-07 不支持 $ref 合并 properties，必须内联）。ajv 会编译每个分支的完整定义。

- [x] **Step 2: 验证顶层 schema 是合法 JSON**

Run: `node -e "JSON.parse(require('fs').readFileSync('schemas/agent-replay.schema.json','utf8')); console.log('OK')"`
Expected: `OK`，无错误

- [x] **Step 3: Commit**

```bash
git add schemas/agent-replay.schema.json
git commit -m "feat(data-standard): add top-level agent-replay schema with oneOf type dispatch"
```

archived-with: 2026-06-24-agent-replay-data-standard
---

## Task 4: Schema loader（ajv 实例装配）

**Files:**
- Create: `src/validator/schema-loader.ts`
- Test: `test/schema-loading.test.ts`

**Interfaces:**
- Consumes: `schemas/agent-replay.schema.json`（Task 3）、8 个 `schemas/events/*.schema.json`（Task 2）
- Produces: `loadSchemas(): Ajv` —— 返回一个已编译顶层 schema + 8 payload schema 的 ajv 实例，供 `validateDocument`（Task 7）与测试使用。ajv 实例配置 `ajv-formats` 注册 `date-time` 格式。

- [x] **Step 1: 写失败测试 `test/schema-loading.test.ts`**

```typescript
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadSchemas } from '../src/validator/schema-loader.ts';

test('loadSchemas returns an ajv instance with top-level schema compiled', () => {
  const ajv = loadSchemas();
  assert.ok(ajv.getSchema('https://agent-replay.org/schemas/0.1.0/agent-replay.schema.json'));
});

test('loadSchemas registers all 8 payload schemas', () => {
  const ajv = loadSchemas();
  const types = ['read_file', 'edit_file', 'search_code', 'run_test', 'open_browser', 'call_api', 'llm_call', 'decision'];
  for (const t of types) {
    const id = `https://agent-replay.org/schemas/0.1.0/events/${t}.schema.json`;
    assert.ok(ajv.getSchema(id), `missing payload schema for ${t}`);
  }
});

test('loadSchemas resolves $ref from top-level to payload schema', () => {
  const ajv = loadSchemas();
  // A minimal valid read_file document — if $ref resolution is broken, validate fails
  const doc = {
    schema_version: '0.1.0',
    session: { id: 's1', agent: 'claude-code', agent_version: '1.0.0', model: 'm', started_at: '2026-06-25T00:00:00Z' },
    events: [
      { id: 'e1', timestamp: '2026-06-25T00:00:01Z', type: 'read_file', outcome: 'success', payload: { path: '/a.txt' } }
    ]
  };
  const valid = ajv.validate('https://agent-replay.org/schemas/0.1.0/agent-replay.schema.json', doc);
  assert.equal(valid, true, `expected valid, got errors: ${JSON.stringify(ajv.errors)}`);
});

test('loadSchemas rejects unknown core type', () => {
  const ajv = loadSchemas();
  const doc = {
    schema_version: '0.1.0',
    session: { id: 's1', agent: 'a', agent_version: '1', model: 'm', started_at: '2026-06-25T00:00:00Z' },
    events: [
      { id: 'e1', timestamp: '2026-06-25T00:00:01Z', type: 'not_a_type', outcome: 'success', payload: {} }
    ]
  };
  const valid = ajv.validate('https://agent-replay.org/schemas/0.1.0/agent-replay.schema.json', doc);
  assert.equal(valid, false);
});
```

- [x] **Step 2: 运行测试验证失败**

Run: `node --test --import tsx test/schema-loading.test.ts`
Expected: FAIL —— 模块 `../src/validator/schema-loader.ts` 不存在

- [x] **Step 3: 实现 `src/validator/schema-loader.ts`**

```typescript
import Ajv from 'ajv';
import addFormats from 'ajv-formats';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const SCHEMAS_DIR = resolve(__dirname, '..', '..', 'schemas');

const CORE_TYPES = ['read_file', 'edit_file', 'search_code', 'run_test', 'open_browser', 'call_api', 'llm_call', 'decision'] as const;

/**
 * 加载顶层 schema + 8 个 payload schema 到 ajv 实例。
 * payload schema 必须先 addSchema（注册 $id），再编译顶层 schema（其 $ref 才能解析）。
 * 返回的 ajv 已配置 date-time format 校验。
 */
export function loadSchemas(): Ajv {
  const ajv = new Ajv({ allErrors: true, strict: false });
  addFormats(ajv);

  // 先注册 8 个 payload schema（按 $id）
  for (const t of CORE_TYPES) {
    const path = resolve(SCHEMAS_DIR, 'events', `${t}.schema.json`);
    const schema = JSON.parse(readFileSync(path, 'utf8'));
    ajv.addSchema(schema);
  }

  // 再编译顶层 schema（其 oneOf 分支 $ref 引用 payload schema 的 $id）
  const topPath = resolve(SCHEMAS_DIR, 'agent-replay.schema.json');
  const topSchema = JSON.parse(readFileSync(topPath, 'utf8'));
  ajv.addSchema(topSchema);

  return ajv;
}
```

- [x] **Step 4: 运行测试验证通过**

Run: `node --test --import tsx test/schema-loading.test.ts`
Expected: PASS（4 tests）

- [x] **Step 5: Commit**

```bash
git add src/validator/schema-loader.ts test/schema-loading.test.ts
git commit -m "feat(data-standard): add schema loader with ajv + payload $ref resolution"
```

archived-with: 2026-06-24-agent-replay-data-standard
---

## Task 5: validateReferential（引用完整性 + 循环检测）

**Files:**
- Create: `src/validator/referential.ts`
- Test: `test/referential.test.ts`

**Interfaces:**
- Consumes: `ValidationError`、`ErrorCode`、`AgentReplayDocument`（Task 1 的 `src/validator/types.ts`）
- Produces: `validateReferential(doc: unknown): ValidationError[]` —— 校验：
  1. event id 在 session 内唯一
  2. event.action_id 可解析到 actions[].id
  3. event.decision_id 可解析到 decisions[].id
  4. event.parent_event_id 可解析到 events[].id
  5. action.event_ids 每个可解析到 events[].id
  6. action.decision_id 可解析到 decisions[].id（若存在）
  7. parent_event_id 链无环（A→B→A 或 A→B→C→A）

- [x] **Step 1: 写失败测试 `test/referential.test.ts`**

```typescript
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateReferential } from '../src/validator/referential.ts';
import { ErrorCode } from '../src/validator/types.ts';

function baseDoc(overrides: Record<string, unknown> = {}) {
  return {
    schema_version: '0.1.0',
    session: { id: 's1', agent: 'a', agent_version: '1', model: 'm', started_at: '2026-06-25T00:00:00Z' },
    events: [
      { id: 'e1', timestamp: '2026-06-25T00:00:01Z', type: 'read_file', outcome: 'success', payload: { path: '/a' } }
    ],
    ...overrides
  };
}

test('valid document with no cross-references returns no errors', () => {
  const errors = validateReferential(baseDoc());
  assert.deepEqual(errors, []);
});

test('duplicate event id is flagged', () => {
  const doc = baseDoc({
    events: [
      { id: 'e1', timestamp: '2026-06-25T00:00:01Z', type: 'read_file', outcome: 'success', payload: { path: '/a' } },
      { id: 'e1', timestamp: '2026-06-25T00:00:02Z', type: 'read_file', outcome: 'success', payload: { path: '/b' } }
    ]
  });
  const errors = validateReferential(doc);
  assert.ok(errors.some(e => e.code === ErrorCode.DUPLICATE_EVENT_ID));
});

test('orphan action_id on event is flagged', () => {
  const doc = baseDoc({
    events: [
      { id: 'e1', timestamp: '2026-06-25T00:00:01Z', type: 'read_file', outcome: 'success', payload: { path: '/a' }, action_id: 'act_99' }
    ]
  });
  const errors = validateReferential(doc);
  assert.ok(errors.some(e => e.code === ErrorCode.ORPHAN_ACTION_ID));
});

test('orphan decision_id on event is flagged', () => {
  const doc = baseDoc({
    events: [
      { id: 'e1', timestamp: '2026-06-25T00:00:01Z', type: 'read_file', outcome: 'success', payload: { path: '/a' }, decision_id: 'dec_99' }
    ]
  });
  const errors = validateReferential(doc);
  assert.ok(errors.some(e => e.code === ErrorCode.ORPHAN_DECISION_ID));
});

test('orphan parent_event_id is flagged', () => {
  const doc = baseDoc({
    events: [
      { id: 'e1', timestamp: '2026-06-25T00:00:01Z', type: 'read_file', outcome: 'success', payload: { path: '/a' }, parent_event_id: 'e_missing' }
    ]
  });
  const errors = validateReferential(doc);
  assert.ok(errors.some(e => e.code === ErrorCode.ORPHAN_PARENT_EVENT_ID));
});

test('orphan event_id in action.event_ids is flagged', () => {
  const doc = baseDoc({
    actions: [{ id: 'act_1', type: 'debug', event_ids: ['e_missing'] }]
  });
  const errors = validateReferential(doc);
  assert.ok(errors.some(e => e.code === ErrorCode.ORPHAN_EVENT_ID_IN_ACTION));
});

test('circular parent chain A->B->A is flagged', () => {
  const doc = baseDoc({
    events: [
      { id: 'a', timestamp: '2026-06-25T00:00:01Z', type: 'read_file', outcome: 'success', payload: { path: '/a' }, parent_event_id: 'b' },
      { id: 'b', timestamp: '2026-06-25T00:00:02Z', type: 'read_file', outcome: 'success', payload: { path: '/b' }, parent_event_id: 'a' }
    ]
  });
  const errors = validateReferential(doc);
  assert.ok(errors.some(e => e.code === ErrorCode.CIRCULAR_PARENT), `errors: ${JSON.stringify(errors)}`);
});

test('circular parent chain A->B->C->A is flagged', () => {
  const doc = baseDoc({
    events: [
      { id: 'a', timestamp: '2026-06-25T00:00:01Z', type: 'read_file', outcome: 'success', payload: { path: '/a' }, parent_event_id: 'c' },
      { id: 'b', timestamp: '2026-06-25T00:00:02Z', type: 'read_file', outcome: 'success', payload: { path: '/b' }, parent_event_id: 'a' },
      { id: 'c', timestamp: '2026-06-25T00:00:03Z', type: 'read_file', outcome: 'success', payload: { path: '/c' }, parent_event_id: 'b' }
    ]
  });
  const errors = validateReferential(doc);
  assert.ok(errors.some(e => e.code === ErrorCode.CIRCULAR_PARENT));
});

test('valid parent chain a->b (no cycle) passes', () => {
  const doc = baseDoc({
    events: [
      { id: 'b', timestamp: '2026-06-25T00:00:01Z', type: 'read_file', outcome: 'success', payload: { path: '/b' } },
      { id: 'a', timestamp: '2026-06-25T00:00:02Z', type: 'read_file', outcome: 'success', payload: { path: '/a' }, parent_event_id: 'b' }
    ]
  });
  const errors = validateReferential(doc);
  assert.deepEqual(errors, []);
});
```

- [x] **Step 2: 运行测试验证失败**

Run: `node --test --import tsx test/referential.test.ts`
Expected: FAIL —— 模块不存在

- [x] **Step 3: 实现 `src/validator/referential.ts`**

```typescript
import { ValidationError, ErrorCode, AgentReplayDocument } from './types.ts';

/**
 * 校验跨文档引用完整性 + parent_event_id 循环检测。
 * JSON Schema 无法表达跨文档引用，此函数负责语义层校验。
 * 返回所有错误（非短路），空数组 = 通过。
 */
export function validateReferential(doc: unknown): ValidationError[] {
  const errors: ValidationError[] = [];
  const d = doc as AgentReplayDocument;
  if (!d || typeof d !== 'object') return errors;

  const events = Array.isArray(d.events) ? d.events : [];
  const actions = Array.isArray(d.actions) ? d.actions : [];
  const decisions = Array.isArray(d.decisions) ? d.decisions : [];

  // 构建 id 索引
  const eventIds = new Set<string>();
  const actionIds = new Set<string>();
  const decisionIds = new Set<string>();

  // 1. event id 唯一性
  events.forEach((ev, i) => {
    const id = ev?.id as string | undefined;
    if (typeof id !== 'string') return;
    if (eventIds.has(id)) {
      errors.push({ code: ErrorCode.DUPLICATE_EVENT_ID, message: `Duplicate event id: ${id}`, path: `/events/${i}/id` });
    } else {
      eventIds.add(id);
    }
  });

  actions.forEach(a => { if (typeof a?.id === 'string') actionIds.add(a.id); });
  decisions.forEach(dec => { if (typeof dec?.id === 'string') decisionIds.add(dec.id); });

  // 2. event.action_id / decision_id / parent_event_id 可解析
  events.forEach((ev, i) => {
    const basePath = `/events/${i}`;
    if (typeof ev?.action_id === 'string' && !actionIds.has(ev.action_id)) {
      errors.push({ code: ErrorCode.ORPHAN_ACTION_ID, message: `action_id ${ev.action_id} does not resolve to any action`, path: `${basePath}/action_id` });
    }
    if (typeof ev?.decision_id === 'string' && !decisionIds.has(ev.decision_id)) {
      errors.push({ code: ErrorCode.ORPHAN_DECISION_ID, message: `decision_id ${ev.decision_id} does not resolve to any decision`, path: `${basePath}/decision_id` });
    }
    if (typeof ev?.parent_event_id === 'string' && !eventIds.has(ev.parent_event_id)) {
      errors.push({ code: ErrorCode.ORPHAN_PARENT_EVENT_ID, message: `parent_event_id ${ev.parent_event_id} does not resolve to any event`, path: `${basePath}/parent_event_id` });
    }
  });

  // 3. action.event_ids 可解析 + action.decision_id 可解析
  actions.forEach((a, i) => {
    const basePath = `/actions/${i}`;
    const eventIdsArr = Array.isArray(a?.event_ids) ? a.event_ids : [];
    eventIdsArr.forEach((eid: string, j: number) => {
      if (!eventIds.has(eid)) {
        errors.push({ code: ErrorCode.ORPHAN_EVENT_ID_IN_ACTION, message: `event_id ${eid} in action does not resolve to any event`, path: `${basePath}/event_ids/${j}` });
      }
    });
    if (typeof a?.decision_id === 'string' && !decisionIds.has(a.decision_id)) {
      errors.push({ code: ErrorCode.ORPHAN_DECISION_ID, message: `decision_id ${a.decision_id} on action does not resolve to any decision`, path: `${basePath}/decision_id` });
    }
  });

  // 4. parent_event_id 循环检测
  const parentMap = new Map<string, string | undefined>();
  events.forEach(ev => {
    const id = ev?.id as string | undefined;
    if (typeof id === 'string') {
      parentMap.set(id, typeof ev?.parent_event_id === 'string' ? ev.parent_event_id : undefined);
    }
  });

  for (const startId of parentMap.keys()) {
    const visited = new Set<string>();
    let current: string | undefined = startId;
    while (current && parentMap.has(current)) {
      if (visited.has(current)) {
        // 发现环 —— 仅在回到环的起点时报告一次，避免重复
        if (current === startId) {
          errors.push({ code: ErrorCode.CIRCULAR_PARENT, message: `Circular parent_event_id chain detected starting at ${startId}`, path: `/events` });
        }
        break;
      }
      visited.add(current);
      current = parentMap.get(current);
    }
  }

  return errors;
}
```

- [x] **Step 4: 运行测试验证通过**

Run: `node --test --import tsx test/referential.test.ts`
Expected: PASS（9 tests）

- [x] **Step 5: Commit**

```bash
git add src/validator/referential.ts test/referential.test.ts
git commit -m "feat(data-standard): add validateReferential for cross-doc refs and cycle detection"
```

archived-with: 2026-06-24-agent-replay-data-standard
---

## Task 6: validateTokensPlacement（tokens 放置约束）

**Files:**
- Create: `src/validator/tokens-placement.ts`
- Test: `test/tokens-placement.test.ts`

**Interfaces:**
- Consumes: `ValidationError`、`ErrorCode`、`AgentReplayDocument`（Task 1）
- Produces: `validateTokensPlacement(doc: unknown): ValidationError[]` —— 校验：
  - `type === "llm_call"` 的事件必须含 `tokens` 对象（且含 input/output，但 input/output 必需由 schema 保证，此处只校验 tokens 存在）
  - `type !== "llm_call"` 的事件禁止含 `tokens`

- [x] **Step 1: 写失败测试 `test/tokens-placement.test.ts`**

```typescript
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateTokensPlacement } from '../src/validator/tokens-placement.ts';
import { ErrorCode } from '../src/validator/types.ts';

function makeDoc(events: Array<Record<string, unknown>>) {
  return {
    schema_version: '0.1.0',
    session: { id: 's1', agent: 'a', agent_version: '1', model: 'm', started_at: '2026-06-25T00:00:00Z' },
    events
  };
}

test('llm_call with tokens passes', () => {
  const doc = makeDoc([
    { id: 'e1', timestamp: '2026-06-25T00:00:01Z', type: 'llm_call', outcome: 'success', payload: { messages_count: 1 }, tokens: { input: 10, output: 20 } }
  ]);
  assert.deepEqual(validateTokensPlacement(doc), []);
});

test('llm_call missing tokens is flagged', () => {
  const doc = makeDoc([
    { id: 'e1', timestamp: '2026-06-25T00:00:01Z', type: 'llm_call', outcome: 'success', payload: { messages_count: 1 } }
  ]);
  const errors = validateTokensPlacement(doc);
  assert.ok(errors.some(e => e.code === ErrorCode.LLM_CALL_MISSING_TOKENS));
});

test('read_file with tokens is flagged', () => {
  const doc = makeDoc([
    { id: 'e1', timestamp: '2026-06-25T00:00:01Z', type: 'read_file', outcome: 'success', payload: { path: '/a' }, tokens: { input: 10, output: 20 } }
  ]);
  const errors = validateTokensPlacement(doc);
  assert.ok(errors.some(e => e.code === ErrorCode.NON_LLM_CALL_WITH_TOKENS));
});

test('extension event with tokens is flagged', () => {
  const doc = makeDoc([
    { id: 'e1', timestamp: '2026-06-25T00:00:01Z', type: 'ext:claude-code:plan-tool', outcome: 'success', payload: {}, tokens: { input: 10, output: 20 } }
  ]);
  const errors = validateTokensPlacement(doc);
  assert.ok(errors.some(e => e.code === ErrorCode.NON_LLM_CALL_WITH_TOKENS));
});

test('read_file without tokens passes', () => {
  const doc = makeDoc([
    { id: 'e1', timestamp: '2026-06-25T00:00:01Z', type: 'read_file', outcome: 'success', payload: { path: '/a' } }
  ]);
  assert.deepEqual(validateTokensPlacement(doc), []);
});
```

- [x] **Step 2: 运行测试验证失败**

Run: `node --test --import tsx test/tokens-placement.test.ts`
Expected: FAIL —— 模块不存在

- [x] **Step 3: 实现 `src/validator/tokens-placement.ts`**

```typescript
import { ValidationError, ErrorCode, AgentReplayDocument } from './types.ts';

/**
 * 校验 tokens 放置：仅 llm_call 事件可携带 tokens。
 * JSON Schema 的 if/then/else 难以优雅表达此约束，由本函数负责。
 * 返回所有错误（非短路），空数组 = 通过。
 */
export function validateTokensPlacement(doc: unknown): ValidationError[] {
  const errors: ValidationError[] = [];
  const d = doc as AgentReplayDocument;
  if (!d || !Array.isArray(d.events)) return errors;

  d.events.forEach((ev, i) => {
    const type = ev?.type as string | undefined;
    const hasTokens = ev !== null && typeof ev === 'object' && 'tokens' in ev && ev.tokens !== undefined;
    const basePath = `/events/${i}`;

    if (type === 'llm_call') {
      if (!hasTokens) {
        errors.push({ code: ErrorCode.LLM_CALL_MISSING_TOKENS, message: `llm_call event must include tokens`, path: basePath });
      }
    } else {
      if (hasTokens) {
        errors.push({ code: ErrorCode.NON_LLM_CALL_WITH_TOKENS, message: `tokens field is only allowed on llm_call events (got type: ${type})`, path: `${basePath}/tokens` });
      }
    }
  });

  return errors;
}
```

- [x] **Step 4: 运行测试验证通过**

Run: `node --test --import tsx test/tokens-placement.test.ts`
Expected: PASS（5 tests）

- [x] **Step 5: Commit**

```bash
git add src/validator/tokens-placement.ts test/tokens-placement.test.ts
git commit -m "feat(data-standard): add validateTokensPlacement for llm_call-only token constraint"
```

archived-with: 2026-06-24-agent-replay-data-standard
---

## Task 7: validateDocument（三层校验组合）

**Files:**
- Create: `src/validator/index.ts`
- Test: `test/validate-document.test.ts`（本任务新增的轻量组合测试；样例/负面用例测试在 Task 11/12）

**Interfaces:**
- Consumes: `loadSchemas`（Task 4）、`validateReferential`（Task 5）、`validateTokensPlacement`（Task 6）、`ValidationError`、`ErrorCode`（Task 1）
- Produces: `validateDocument(doc: unknown): ValidationError[]` —— 组合三层：ajv 结构校验（错误转 `SCHEMA_VIOLATION`）+ referential + tokensPlacement，全部执行，返回合并错误数组。空 = 有效。

- [x] **Step 1: 写失败测试 `test/validate-document.test.ts`**

```typescript
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateDocument } from '../src/validator/index.ts';
import { ErrorCode } from '../src/validator/types.ts';

test('valid minimal document returns no errors', () => {
  const doc = {
    schema_version: '0.1.0',
    session: { id: 's1', agent: 'claude-code', agent_version: '1.0.0', model: 'm', started_at: '2026-06-25T00:00:00Z' },
    events: [
      { id: 'e1', timestamp: '2026-06-25T00:00:01Z', type: 'read_file', outcome: 'success', payload: { path: '/a.txt' } }
    ]
  };
  assert.deepEqual(validateDocument(doc), []);
});

test('document with schema violation returns SCHEMA_VIOLATION errors', () => {
  const doc = {
    schema_version: '0.1.0',
    session: { id: 's1', agent: 'a', agent_version: '1', model: 'm', started_at: '2026-06-25T00:00:00Z' },
    events: [
      { id: 'e1', timestamp: '2026-06-25T00:00:01Z', type: 'read_file', outcome: 'success', payload: {} }
    ]
  };
  const errors = validateDocument(doc);
  assert.ok(errors.some(e => e.code === ErrorCode.SCHEMA_VIOLATION));
});

test('document with referential error returns both schema (if any) and referential errors (non-short-circuit)', () => {
  const doc = {
    schema_version: '0.1.0',
    session: { id: 's1', agent: 'a', agent_version: '1', model: 'm', started_at: '2026-06-25T00:00:00Z' },
    events: [
      { id: 'e1', timestamp: '2026-06-25T00:00:01Z', type: 'read_file', outcome: 'success', payload: { path: '/a' }, action_id: 'act_missing' }
    ]
  };
  const errors = validateDocument(doc);
  assert.ok(errors.some(e => e.code === ErrorCode.ORPHAN_ACTION_ID));
});

test('document with tokens placement error returns tokens error (non-short-circuit)', () => {
  const doc = {
    schema_version: '0.1.0',
    session: { id: 's1', agent: 'a', agent_version: '1', model: 'm', started_at: '2026-06-25T00:00:00Z' },
    events: [
      { id: 'e1', timestamp: '2026-06-25T00:00:01Z', type: 'read_file', outcome: 'success', payload: { path: '/a' }, tokens: { input: 1, output: 2 } }
    ]
  };
  const errors = validateDocument(doc);
  assert.ok(errors.some(e => e.code === ErrorCode.NON_LLM_CALL_WITH_TOKENS));
});
```

- [x] **Step 2: 运行测试验证失败**

Run: `node --test --import tsx test/validate-document.test.ts`
Expected: FAIL —— 模块不存在

- [x] **Step 3: 实现 `src/validator/index.ts`**

```typescript
import { loadSchemas } from './schema-loader.ts';
import { validateReferential } from './referential.ts';
import { validateTokensPlacement } from './tokens-placement.ts';
import { ValidationError, ErrorCode } from './types.ts';

const TOP_LEVEL_ID = 'https://agent-replay.org/schemas/0.1.0/agent-replay.schema.json';

// 模块级单例：ajv 编译开销大，复用同一实例
let ajvInstance: ReturnType<typeof loadSchemas> | null = null;
function getAjv() {
  if (!ajvInstance) ajvInstance = loadSchemas();
  return ajvInstance;
}

/**
 * 三层校验组合：结构（ajv）+ 引用完整性 + tokens 放置。
 * 全部执行（非短路），返回所有错误。空数组 = 文档有效。
 */
export function validateDocument(doc: unknown): ValidationError[] {
  const errors: ValidationError[] = [];

  // 1. 结构校验
  const ajv = getAjv();
  const valid = ajv.validate(TOP_LEVEL_ID, doc);
  if (!valid) {
    const ajvErrors = ajv.errors ?? [];
    for (const e of ajvErrors) {
      errors.push({
        code: ErrorCode.SCHEMA_VIOLATION,
        message: e.message ?? 'schema violation',
        path: e.instancePath || '/'
      });
    }
  }

  // 2. 引用完整性校验（非短路）
  errors.push(...validateReferential(doc));

  // 3. tokens 放置校验（非短路）
  errors.push(...validateTokensPlacement(doc));

  return errors;
}

export { loadSchemas, validateReferential, validateTokensPlacement };
export { ValidationError, ErrorCode, AgentReplayDocument } from './types.ts';
```

- [x] **Step 4: 运行测试验证通过**

Run: `node --test --import tsx test/validate-document.test.ts`
Expected: PASS（4 tests）

- [x] **Step 5: 运行全部测试确认无回归**

Run: `npm test`
Expected: 所有测试通过（schema-loading + referential + tokens-placement + validate-document）

- [x] **Step 6: Commit**

```bash
git add src/validator/index.ts test/validate-document.test.ts
git commit -m "feat(data-standard): add validateDocument combining schema + referential + tokens checks"
```

archived-with: 2026-06-24-agent-replay-data-standard
---

## Task 8: 样例文档（正面用例）

**Files:**
- Create: `examples/minimal-session.json`
- Create: `examples/claude-code-session.json`
- Create: `examples/extension-event.json`

**Interfaces:**
- Consumes: 顶层 schema（Task 3）——样例必须通过 `validateDocument`
- Produces: 3 个合法 JSON 文档，供 `test/validate-examples.test.ts`（Task 10）校验。对应 spec `agent-replay-schema` 的 "Minimal valid document" scenario 与 `replay-aggregation-model` 的 "Minimal replayable document" scenario。

- [x] **Step 1: 创建 `examples/minimal-session.json`**

```json
{
  "schema_version": "0.1.0",
  "session": {
    "id": "session_minimal_0001",
    "agent": "claude-code",
    "agent_version": "1.0.0",
    "model": "claude-opus-4-7",
    "started_at": "2026-06-25T09:00:00Z",
    "goal": "Read a single file to verify the data standard."
  },
  "events": [
    {
      "id": "evt_0001",
      "timestamp": "2026-06-25T09:00:01Z",
      "type": "read_file",
      "outcome": "success",
      "payload": {
        "path": "/home/user/project/README.md",
        "bytes": 1024
      }
    }
  ]
}
```

- [x] **Step 2: 创建 `examples/claude-code-session.json`**

```json
{
  "schema_version": "0.1.0",
  "session": {
    "id": "session_claude_0001",
    "agent": "claude-code",
    "agent_version": "1.2.0",
    "model": "claude-opus-4-7",
    "started_at": "2026-06-25T10:00:00Z",
    "ended_at": "2026-06-25T10:15:00Z",
    "goal": "Fix a failing test in the auth module."
  },
  "events": [
    {
      "id": "evt_0001",
      "timestamp": "2026-06-25T10:00:01Z",
      "type": "llm_call",
      "outcome": "success",
      "payload": { "messages_count": 3 },
      "tokens": { "input": 1200, "output": 350, "cache_read": 800, "cache_write": 200, "cost_usd": 0.012 }
    },
    {
      "id": "evt_0002",
      "timestamp": "2026-06-25T10:00:05Z",
      "type": "search_code",
      "outcome": "success",
      "payload": { "query": "def authenticate", "scope": "src/", "match_count": 2 },
      "action_id": "act_0001"
    },
    {
      "id": "evt_0003",
      "timestamp": "2026-06-25T10:00:10Z",
      "type": "read_file",
      "outcome": "success",
      "payload": { "path": "src/auth.py", "bytes": 2048 },
      "action_id": "act_0001"
    },
    {
      "id": "evt_0004",
      "timestamp": "2026-06-25T10:05:00Z",
      "type": "decision",
      "outcome": "success",
      "payload": { "chosen": "add retry decorator", "rejected": ["rewrite auth logic", "disable test"], "rationale": "Minimal change, addresses flaky network." },
      "decision_id": "dec_0001"
    },
    {
      "id": "evt_0005",
      "timestamp": "2026-06-25T10:06:00Z",
      "type": "edit_file",
      "outcome": "success",
      "payload": { "path": "src/auth.py", "diff": "--- a/src/auth.py\n+++ b/src/auth.py\n@@ -1,3 +1,6 @@\n+import functools\n+\n+@functools.retry(3)\n def authenticate():", "bytes_added": 60, "bytes_removed": 0 },
      "action_id": "act_0001",
      "decision_id": "dec_0001"
    },
    {
      "id": "evt_0006",
      "timestamp": "2026-06-25T10:07:00Z",
      "type": "run_test",
      "outcome": "success",
      "payload": { "command": "pytest tests/test_auth.py", "exit_code": 0, "duration_ms": 4500 },
      "action_id": "act_0001"
    },
    {
      "id": "evt_0007",
      "timestamp": "2026-06-25T10:07:30Z",
      "type": "read_file",
      "outcome": "success",
      "payload": { "path": "tests/test_auth.py", "bytes": 512 },
      "parent_event_id": "evt_0006"
    }
  ],
  "actions": [
    {
      "id": "act_0001",
      "type": "debug",
      "event_ids": ["evt_0002", "evt_0003", "evt_0005", "evt_0006"],
      "decision_id": "dec_0001"
    }
  ],
  "decisions": [
    {
      "id": "dec_0001",
      "chosen": "add retry decorator",
      "rejected": ["rewrite auth logic", "disable test"],
      "rationale": "Minimal change, addresses flaky network.",
      "timestamp": "2026-06-25T10:05:00Z"
    }
  ]
}
```

- [x] **Step 3: 创建 `examples/extension-event.json`**

```json
{
  "schema_version": "0.1.0",
  "session": {
    "id": "session_ext_0001",
    "agent": "claude-code",
    "agent_version": "1.2.0",
    "model": "claude-opus-4-7",
    "started_at": "2026-06-25T11:00:00Z",
    "goal": "Demonstrate extension event type with freeform payload."
  },
  "events": [
    {
      "id": "evt_0001",
      "timestamp": "2026-06-25T11:00:01Z",
      "type": "ext:claude-code:plan-tool",
      "outcome": "success",
      "payload": {
        "plan_steps": ["read files", "edit", "test"],
        "tool_version": "0.3.0"
      },
      "payload_schema_ref": "https://example.com/schemas/claude-code-plan-tool.json"
    },
    {
      "id": "evt_0002",
      "timestamp": "2026-06-25T11:00:05Z",
      "type": "read_file",
      "outcome": "success",
      "payload": { "path": "/tmp/plan.md" }
    }
  ]
}
```

- [x] **Step 4: 验证 3 个文件是合法 JSON**

Run: `node -e "for (const f of ['minimal-session','claude-code-session','extension-event']) { JSON.parse(require('fs').readFileSync('examples/'+f+'.json','utf8')); console.log(f+' OK'); }"`
Expected: 3 行 `<name> OK`

- [x] **Step 5: Commit**

```bash
git add examples/
git commit -m "feat(data-standard): add 3 example replay documents"
```

archived-with: 2026-06-24-agent-replay-data-standard
---

## Task 9: 11 个负面用例 fixtures

**Files:**
- Create: `test/fixtures/invalid/duplicate-event-id.json`
- Create: `test/fixtures/invalid/orphan-action-id.json`
- Create: `test/fixtures/invalid/orphan-decision-id.json`
- Create: `test/fixtures/invalid/orphan-parent-event-id.json`
- Create: `test/fixtures/invalid/orphan-event-id-in-action.json`
- Create: `test/fixtures/invalid/circular-parent.json`
- Create: `test/fixtures/invalid/llm-call-missing-tokens.json`
- Create: `test/fixtures/invalid/non-llm-call-with-tokens.json`
- Create: `test/fixtures/invalid/malformed-ext-type.json`
- Create: `test/fixtures/invalid/unknown-core-type.json`
- Create: `test/fixtures/invalid/missing-required-payload-field.json`
- Create: `test/fixtures/invalid/README.md`（每个用例标注对应 spec scenario）

**Interfaces:**
- Consumes: 无（静态 JSON 文件）
- Produces: 11 个故意违规的 JSON 文档 + 1 个 README 索引。`test/negative-cases.test.ts`（Task 11）遍历目录断言每个文件 `validateDocument` 返回非空且错误码匹配预期。文件名 = 用例名，防漂移。

- [x] **Step 1: 创建 `test/fixtures/invalid/duplicate-event-id.json`**

```json
{
  "// scenario": "agent-replay-schema: Event identifier scoping -> Duplicate IDs within a session",
  "schema_version": "0.1.0",
  "session": { "id": "s1", "agent": "a", "agent_version": "1", "model": "m", "started_at": "2026-06-25T00:00:00Z" },
  "events": [
    { "id": "evt_0001", "timestamp": "2026-06-25T00:00:01Z", "type": "read_file", "outcome": "success", "payload": { "path": "/a" } },
    { "id": "evt_0001", "timestamp": "2026-06-25T00:00:02Z", "type": "read_file", "outcome": "success", "payload": { "path": "/b" } }
  ]
}
```

> **注**：`//` 键是非法 JSON。为保证文件是合法 JSON（测试用 `JSON.parse` 加载），改用普通键 `"_scenario"` 放在顶层，校验器会因 `additionalProperties: false` 报 SCHEMA_VIOLATION——但这会让所有用例都带 SCHEMA_VIOLATION 噪声。因此本计划采用：scenario 标注放在配套 README.md 中，fixture 文件本身保持纯净 JSON。下方所有 fixture 不含 `//` 注释键。

重写 `test/fixtures/invalid/duplicate-event-id.json`：

```json
{
  "schema_version": "0.1.0",
  "session": { "id": "s1", "agent": "a", "agent_version": "1", "model": "m", "started_at": "2026-06-25T00:00:00Z" },
  "events": [
    { "id": "evt_0001", "timestamp": "2026-06-25T00:00:01Z", "type": "read_file", "outcome": "success", "payload": { "path": "/a" } },
    { "id": "evt_0001", "timestamp": "2026-06-25T00:00:02Z", "type": "read_file", "outcome": "success", "payload": { "path": "/b" } }
  ]
}
```

- [x] **Step 2: 创建 `test/fixtures/invalid/orphan-action-id.json`**

```json
{
  "schema_version": "0.1.0",
  "session": { "id": "s1", "agent": "a", "agent_version": "1", "model": "m", "started_at": "2026-06-25T00:00:00Z" },
  "events": [
    { "id": "evt_0001", "timestamp": "2026-06-25T00:00:01Z", "type": "read_file", "outcome": "success", "payload": { "path": "/a" }, "action_id": "act_missing" }
  ]
}
```

- [x] **Step 3: 创建 `test/fixtures/invalid/orphan-decision-id.json`**

```json
{
  "schema_version": "0.1.0",
  "session": { "id": "s1", "agent": "a", "agent_version": "1", "model": "m", "started_at": "2026-06-25T00:00:00Z" },
  "events": [
    { "id": "evt_0001", "timestamp": "2026-06-25T00:00:01Z", "type": "read_file", "outcome": "success", "payload": { "path": "/a" }, "decision_id": "dec_missing" }
  ]
}
```

- [x] **Step 4: 创建 `test/fixtures/invalid/orphan-parent-event-id.json`**

```json
{
  "schema_version": "0.1.0",
  "session": { "id": "s1", "agent": "a", "agent_version": "1", "model": "m", "started_at": "2026-06-25T00:00:00Z" },
  "events": [
    { "id": "evt_0001", "timestamp": "2026-06-25T00:00:01Z", "type": "read_file", "outcome": "success", "payload": { "path": "/a" }, "parent_event_id": "evt_missing" }
  ]
}
```

- [x] **Step 5: 创建 `test/fixtures/invalid/orphan-event-id-in-action.json`**

```json
{
  "schema_version": "0.1.0",
  "session": { "id": "s1", "agent": "a", "agent_version": "1", "model": "m", "started_at": "2026-06-25T00:00:00Z" },
  "events": [
    { "id": "evt_0001", "timestamp": "2026-06-25T00:00:01Z", "type": "read_file", "outcome": "success", "payload": { "path": "/a" } }
  ],
  "actions": [
    { "id": "act_0001", "type": "debug", "event_ids": ["evt_missing"] }
  ]
}
```

- [x] **Step 6: 创建 `test/fixtures/invalid/circular-parent.json`**

```json
{
  "schema_version": "0.1.0",
  "session": { "id": "s1", "agent": "a", "agent_version": "1", "model": "m", "started_at": "2026-06-25T00:00:00Z" },
  "events": [
    { "id": "evt_a", "timestamp": "2026-06-25T00:00:01Z", "type": "read_file", "outcome": "success", "payload": { "path": "/a" }, "parent_event_id": "evt_b" },
    { "id": "evt_b", "timestamp": "2026-06-25T00:00:02Z", "type": "read_file", "outcome": "success", "payload": { "path": "/b" }, "parent_event_id": "evt_a" }
  ]
}
```

- [x] **Step 7: 创建 `test/fixtures/invalid/llm-call-missing-tokens.json`**

```json
{
  "schema_version": "0.1.0",
  "session": { "id": "s1", "agent": "a", "agent_version": "1", "model": "m", "started_at": "2026-06-25T00:00:00Z" },
  "events": [
    { "id": "evt_0001", "timestamp": "2026-06-25T00:00:01Z", "type": "llm_call", "outcome": "success", "payload": { "messages_count": 1 } }
  ]
}
```

- [x] **Step 8: 创建 `test/fixtures/invalid/non-llm-call-with-tokens.json`**

```json
{
  "schema_version": "0.1.0",
  "session": { "id": "s1", "agent": "a", "agent_version": "1", "model": "m", "started_at": "2026-06-25T00:00:00Z" },
  "events": [
    { "id": "evt_0001", "timestamp": "2026-06-25T00:00:01Z", "type": "read_file", "outcome": "success", "payload": { "path": "/a" }, "tokens": { "input": 10, "output": 20 } }
  ]
}
```

- [x] **Step 9: 创建 `test/fixtures/invalid/malformed-ext-type.json`**

```json
{
  "schema_version": "0.1.0",
  "session": { "id": "s1", "agent": "a", "agent_version": "1", "model": "m", "started_at": "2026-06-25T00:00:00Z" },
  "events": [
    { "id": "evt_0001", "timestamp": "2026-06-25T00:00:01Z", "type": "ext:claude-code", "outcome": "success", "payload": {} }
  ]
}
```

- [x] **Step 10: 创建 `test/fixtures/invalid/unknown-core-type.json`**

```json
{
  "schema_version": "0.1.0",
  "session": { "id": "s1", "agent": "a", "agent_version": "1", "model": "m", "started_at": "2026-06-25T00:00:00Z" },
  "events": [
    { "id": "evt_0001", "timestamp": "2026-06-25T00:00:01Z", "type": "not_a_type", "outcome": "success", "payload": {} }
  ]
}
```

- [x] **Step 11: 创建 `test/fixtures/invalid/missing-required-payload-field.json`**

```json
{
  "schema_version": "0.1.0",
  "session": { "id": "s1", "agent": "a", "agent_version": "1", "model": "m", "started_at": "2026-06-25T00:00:00Z" },
  "events": [
    { "id": "evt_0001", "timestamp": "2026-06-25T00:00:01Z", "type": "read_file", "outcome": "success", "payload": {} }
  ]
}
```

- [x] **Step 12: 创建 `test/fixtures/invalid/README.md`**

```markdown
# 负面用例索引

每个 fixture 文件是一个故意违规的 `agent-replay.json` 文档。`test/negative-cases.test.ts` 遍历本目录，对每个文件断言 `validateDocument` 返回非空错误且错误码匹配预期。

| 文件 | 对应 spec scenario | 预期错误码 |
|------|---------------------|------------|
| `duplicate-event-id.json` | agent-replay-schema: Event identifier scoping → Duplicate IDs within a session | `DUPLICATE_EVENT_ID` |
| `orphan-action-id.json` | replay-aggregation-model: Aggregation reference integrity → Orphan action_id hint | `ORPHAN_ACTION_ID` |
| `orphan-decision-id.json` | replay-aggregation-model: Aggregation reference integrity | `ORPHAN_DECISION_ID` |
| `orphan-parent-event-id.json` | replay-aggregation-model: Aggregation reference integrity | `ORPHAN_PARENT_EVENT_ID` |
| `orphan-event-id-in-action.json` | replay-aggregation-model: Action aggregation structure | `ORPHAN_EVENT_ID_IN_ACTION` |
| `circular-parent.json` | replay-aggregation-model: Aggregation reference integrity → Circular parent chain | `CIRCULAR_PARENT` |
| `llm-call-missing-tokens.json` | replay-event-types: Token accounting → llm_call missing tokens | `LLM_CALL_MISSING_TOKENS` |
| `non-llm-call-with-tokens.json` | replay-event-types: Token accounting → Non-llm_call carrying tokens | `NON_LLM_CALL_WITH_TOKENS` |
| `malformed-ext-type.json` | replay-event-types: Extension event types → Malformed extension type | `SCHEMA_VIOLATION`（oneOf 无匹配） |
| `unknown-core-type.json` | replay-event-types: Core event type enumeration → Unknown core type | `SCHEMA_VIOLATION`（oneOf 无匹配） |
| `missing-required-payload-field.json` | replay-event-types: Core payload schemas → read_file payload validation | `SCHEMA_VIOLATION`（required path 缺失） |

新增 spec scenario 时，同步在此表与目录中增补 fixture，防止用例与 spec 漂移。
```

- [x] **Step 13: 验证所有 11 个 fixture 是合法 JSON**

Run: `node -e "const fs=require('fs'); const dir='test/fixtures/invalid/'; for (const f of fs.readdirSync(dir).filter(f=>f.endsWith('.json'))) { JSON.parse(fs.readFileSync(dir+f,'utf8')); console.log(f+' OK'); }"`
Expected: 11 行 `<file> OK`

- [x] **Step 14: Commit**

```bash
git add test/fixtures/invalid/
git commit -m "test(data-standard): add 11 negative case fixtures for spec scenarios"
```

archived-with: 2026-06-24-agent-replay-data-standard
---

## Task 10: 样例校验测试

**Files:**
- Create: `test/validate-examples.test.ts`

**Interfaces:**
- Consumes: `validateDocument`（Task 7）、3 个 `examples/*.json`（Task 8）
- Produces: 测试断言 3 个样例文档通过三层校验（`validateDocument` 返回空数组）。对应 spec `agent-replay-schema` 的 "Minimal valid document" scenario 与 `replay-aggregation-model` 的 "Self-contained replay" scenario。

- [x] **Step 1: 写 `test/validate-examples.test.ts`**

```typescript
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateDocument } from '../src/validator/index.ts';

const __dirname = dirname(fileURLToPath(import.meta.url));
const examplesDir = resolve(__dirname, '..', 'examples');

test('all example documents pass validateDocument', () => {
  const files = readdirSync(examplesDir).filter(f => f.endsWith('.json'));
  assert.ok(files.length >= 3, `expected at least 3 examples, found ${files.length}`);
  for (const f of files) {
    const doc = JSON.parse(readFileSync(resolve(examplesDir, f), 'utf8'));
    const errors = validateDocument(doc);
    assert.deepEqual(errors, [], `${f} should be valid but got: ${JSON.stringify(errors)}`);
  }
});

test('minimal-session.json is valid', () => {
  const doc = JSON.parse(readFileSync(resolve(examplesDir, 'minimal-session.json'), 'utf8'));
  assert.deepEqual(validateDocument(doc), []);
});

test('claude-code-session.json is valid', () => {
  const doc = JSON.parse(readFileSync(resolve(examplesDir, 'claude-code-session.json'), 'utf8'));
  assert.deepEqual(validateDocument(doc), []);
});

test('extension-event.json is valid', () => {
  const doc = JSON.parse(readFileSync(resolve(examplesDir, 'extension-event.json'), 'utf8'));
  assert.deepEqual(validateDocument(doc), []);
});
```

- [x] **Step 2: 运行测试验证通过**

Run: `node --test --import tsx test/validate-examples.test.ts`
Expected: PASS（4 tests）

> 如果失败：检查 Task 8 的样例是否与 schema 字段定义一致（如 `additionalProperties: false` 是否拒绝多余字段、`date-time` 格式是否合法 ISO 8601）。

- [x] **Step 3: Commit**

```bash
git add test/validate-examples.test.ts
git commit -m "test(data-standard): validate 3 example documents against full validator"
```

archived-with: 2026-06-24-agent-replay-data-standard
---

## Task 11: 负面用例测试

**Files:**
- Create: `test/negative-cases.test.ts`

**Interfaces:**
- Consumes: `validateDocument`（Task 7）、11 个 `test/fixtures/invalid/*.json`（Task 9）、`ErrorCode`（Task 1）
- Produces: 测试遍历 `test/fixtures/invalid/` 目录，对每个 fixture 断言 `validateDocument` 返回非空错误，且错误码集合包含该文件名对应的预期错误码。预期映射见 `test/fixtures/invalid/README.md`。

- [x] **Step 1: 写 `test/negative-cases.test.ts`**

```typescript
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateDocument } from '../src/validator/index.ts';
import { ErrorCode } from '../src/validator/types.ts';

const __dirname = dirname(fileURLToPath(import.meta.url));
const invalidDir = resolve(__dirname, 'fixtures', 'invalid');

// 文件名 -> 至少应包含的预期错误码（来自 README.md 映射表）
const expectedErrorCodes: Record<string, string> = {
  'duplicate-event-id.json': ErrorCode.DUPLICATE_EVENT_ID,
  'orphan-action-id.json': ErrorCode.ORPHAN_ACTION_ID,
  'orphan-decision-id.json': ErrorCode.ORPHAN_DECISION_ID,
  'orphan-parent-event-id.json': ErrorCode.ORPHAN_PARENT_EVENT_ID,
  'orphan-event-id-in-action.json': ErrorCode.ORPHAN_EVENT_ID_IN_ACTION,
  'circular-parent.json': ErrorCode.CIRCULAR_PARENT,
  'llm-call-missing-tokens.json': ErrorCode.LLM_CALL_MISSING_TOKENS,
  'non-llm-call-with-tokens.json': ErrorCode.NON_LLM_CALL_WITH_TOKENS,
  'malformed-ext-type.json': ErrorCode.SCHEMA_VIOLATION,
  'unknown-core-type.json': ErrorCode.SCHEMA_VIOLATION,
  'missing-required-payload-field.json': ErrorCode.SCHEMA_VIOLATION,
};

test('all invalid fixtures fail validation with expected error code', () => {
  const files = readdirSync(invalidDir).filter(f => f.endsWith('.json'));
  assert.equal(files.length, 11, `expected 11 invalid fixtures, found ${files.length}`);

  for (const f of files) {
    const doc = JSON.parse(readFileSync(resolve(invalidDir, f), 'utf8'));
    const errors = validateDocument(doc);
    assert.ok(errors.length > 0, `${f} should fail validation but got no errors`);

    const expectedCode = expectedErrorCodes[f];
    assert.ok(expectedCode, `${f} has no expected error code mapping — update the test`);
    const codes = errors.map(e => e.code);
    assert.ok(
      codes.includes(expectedCode),
      `${f} expected error code ${expectedCode} but got: ${JSON.stringify(codes)}`
    );
  }
});

test('no unexpected files in invalid fixtures dir', () => {
  const files = readdirSync(invalidDir).filter(f => f.endsWith('.json'));
  for (const f of files) {
    assert.ok(expectedErrorCodes[f], `${f} is not in the expected mapping — add it or remove the file`);
  }
});
```

- [x] **Step 2: 运行测试验证通过**

Run: `node --test --import tsx test/negative-cases.test.ts`
Expected: PASS（2 tests，覆盖 11 fixtures）

> 如果失败：对照 `test/fixtures/invalid/README.md` 检查文件名与预期错误码映射；检查 fixture 内容确实触发预期错误（如 `circular-parent.json` 的 parent 链是否真的成环）。

- [x] **Step 3: 运行全部测试**

Run: `npm test`
Expected: 全部通过（schema-loading + referential + tokens-placement + validate-document + validate-examples + negative-cases）

- [x] **Step 4: Commit**

```bash
git add test/negative-cases.test.ts
git commit -m "test(data-standard): validate 11 negative fixtures fail with expected error codes"
```

archived-with: 2026-06-24-agent-replay-data-standard
---

## Task 12: 人类可读规范文档

**Files:**
- Create: `docs/data-standard.md`

**Interfaces:**
- Consumes: 3 个 delta spec（canonical）、Design Doc、8 payload schema 字段定义
- Produces: 人类可读规范，包含：五层模型概述、envelope 字段表、核心类型枚举表、扩展类型说明、4 个已决设计决策及理由、3 个 open questions。对应 tasks.md 6.1-6.3。

- [x] **Step 1: 创建 `docs/data-standard.md`**

```markdown
# Agent Replay 数据标准 v0.1.0

> 本文档是人类可读规范。机器可读的权威来源是 `schemas/agent-replay.schema.json` 及 `schemas/events/*.schema.json`。两者必须一致，CI 用 schema 校验样例文档。

## 概述

`agent-replay.json` 是 AI Agent 会话的可观测数据格式，目标是成为 Agent 领域的 OpenTelemetry。一个文档 = 一个 Replay = 一次可回放的会话。

## 五层聚合模型

从原子到可回放，共五层：

| 层 | 载体 | 必需 | 说明 |
|----|------|------|------|
| Event | `events[]` | 是 | 原子事件，唯一必需层 |
| Action | `actions[]` | 否 | 一组事件构成的逻辑动作（如 debug） |
| Decision | `decisions[]` | 否 | 关键决策点（选 A 弃 B） |
| Session | `session` 对象 | 是 | 一次完整会话，每文档恰好一个 |
| Replay | 文档本身 | 是 | 可回放 artifact |

Action 与 Decision 可选——adapter 可 inline 发射（如 Claude Code 的 Plan 工具），也可留给分析层延迟派生。Event 可带 `action_id`/`decision_id` 提示归属。

## 顶层字段

| 字段 | 类型 | 必需 | 说明 |
|------|------|------|------|
| `schema_version` | string (semver) | 是 | 数据标准版本，如 `"0.1.0"` |
| `session` | object | 是 | 会话元数据 |
| `events` | array (min 1) | 是 | 原子事件，按时间顺序 |
| `actions` | array | 否 | 动作聚合，可为空或省略 |
| `decisions` | array | 否 | 决策聚合，可为空或省略 |

## Session 字段

| 字段 | 类型 | 必需 | 说明 |
|------|------|------|------|
| `id` | string | 是 | 会话唯一标识 |
| `agent` | string | 是 | adapter 标识（如 `claude-code`） |
| `agent_version` | string | 是 | adapter 版本 |
| `model` | string | 是 | 主 LLM 模型标识 |
| `started_at` | ISO 8601 | 是 | 会话开始时间 |
| `ended_at` | ISO 8601 | 否 | 会话结束时间；进行中省略 |
| `goal` | string | 否 | 会话目标描述 |

## Event envelope 字段

所有事件共享 envelope：

| 字段 | 类型 | 必需 | 说明 |
|------|------|------|------|
| `id` | string | 是 | 会话内唯一事件标识 |
| `timestamp` | ISO 8601 | 是 | 事件发生时间 |
| `type` | string | 是 | 核心枚举或 `ext:<adapter>:<name>` |
| `outcome` | enum | 是 | `success` / `failure` / `cancelled` |
| `payload` | object | 是（核心）/ 否（扩展） | 事件特异数据 |
| `action_id` | string | 否 | 归属动作；须可解析到 `actions[]` |
| `decision_id` | string | 否 | 归属决策；须可解析到 `decisions[]` |
| `parent_event_id` | string | 否 | 父事件（嵌套工具调用）；须可解析且无环 |
| `tokens` | object | 否 | token 统计；**仅 `llm_call` 事件可携带** |

## 核心事件类型

| type | payload 必需字段 | payload 可选字段 |
|------|------------------|------------------|
| `read_file` | `path` | `bytes` |
| `edit_file` | `path`, `diff` | `bytes_added`, `bytes_removed` |
| `search_code` | `query` | `scope`, `match_count` |
| `run_test` | `command`, `exit_code` | `duration_ms` |
| `open_browser` | `url` | `purpose` |
| `call_api` | `endpoint`, `method` | `status_code`, `duration_ms` |
| `llm_call` | （无） | `messages_count`；token 数据在 envelope `tokens` 字段 |
| `decision` | `chosen` | `rejected[]`, `rationale` |

## 扩展事件类型

adapter 可用 `ext:<adapter>:<name>` 命名空间发射 agent 专属事件：

- 格式：`^ext:[a-z0-9-]+:[a-z0-9-]+$`（三段式，小写 kebab-case）
- `<adapter>` 应匹配 `session.agent`
- payload 为 freeform（核心标准不校验）
- 可附 `payload_schema_ref`（字符串）指向外部 schema URI，供消费者可选校验

## Token 统计

`tokens` 对象（仅 `llm_call` 事件）：

| 字段 | 类型 | 必需 | 说明 |
|------|------|------|------|
| `input` | integer | 是 | 输入 token |
| `output` | integer | 是 | 输出 token |
| `cache_read` | integer | 否 | 缓存命中 token |
| `cache_write` | integer | 否 | 缓存写入 token |
| `cost_usd` | number | 否 | 估算成本（美元） |

非 `llm_call` 事件携带 `tokens` 视为无效。

## 引用完整性

跨层引用必须可解析：

- `event.action_id` → `actions[].id`
- `event.decision_id` → `decisions[].id`
- `event.parent_event_id` → `events[].id`（且无环）
- `action.event_ids[]` → `events[].id`
- `action.decision_id` → `decisions[].id`

事件 `id` 在 session 内必须唯一。跨 session 合并由存储层用 `(session.id, event.id)` 复合键处理。

## 校验三层架构

文档有效 = 三层校验全部通过：

1. **结构校验**（JSON Schema / ajv）：字段类型、required、oneOf type 分支、payload $ref、semver 格式
2. **引用完整性**（`validateReferential`）：跨文档 ID 解析、parent 链无环、event id 唯一
3. **tokens 放置**（`validateTokensPlacement`）：仅 llm_call 可携带 tokens

三层全部执行（非短路），返回所有错误。JSON Schema 无法表达跨文档引用与 type 依赖约束，故拆分。

## 已决设计决策

1. **semver 版本策略**：`schema_version` 用 semver，v0.x 允许 breaking change，v1.0+ 遵循兼容性规则。备选 capability flags 放弃——v0.1 过度设计。
2. **会话内 ID**：事件 `id` 会话内唯一即可，不强制 UUID。跨 session 合并由存储层复合键处理。
3. **无界嵌套树**：`parent_event_id` 允许任意深度，schema 不限制。UI 层自行折叠。
4. **混合 payload 校验**：8 核心类型强 schema；扩展类型 freeform + 可选 `payload_schema_ref`。OTel 同此做法。

## Open Questions（v0.1 不决，记录给未来）

- **正式标准化治理流程**：v1.0 才定义（谁有权改核心枚举？如何提案？）
- **核心类型必需 vs 可选分级**：v0.1 假设所有核心类型在 adapter 能力范围内必须支持；v0.2 可引入 `REQUIRED_FEATURES` 声明
- **`payload_schema_ref` 标准格式**：URI？相对路径？版本化？v0.1 仅建议字段存在，不规定格式
```

- [x] **Step 2: Commit**

```bash
git add docs/data-standard.md
git commit -m "docs(data-standard): add human-readable spec with five-layer model and decisions"
```

archived-with: 2026-06-24-agent-replay-data-standard
---

## Task 13: README 与项目收尾

**Files:**
- Create: `README.md`
- Modify: `package.json`（补充 `description`、`keywords`、`license`，如有遗漏）

**Interfaces:**
- Consumes: 所有已产出文件
- Produces: 仓库根 README，含项目简介、当前 change 状态、如何运行校验。对应 tasks.md 8.1。

- [x] **Step 1: 创建 `README.md`**

```markdown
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
```

- [x] **Step 2: 运行全部测试确认无回归**

Run: `npm test`
Expected: 全部通过

- [x] **Step 3: 验证 openspec change 结构有效**

Run: `npx openspec validate agent-replay-data-standard`
Expected: 通过（无错误输出，exit code 0）

> 如果 `openspec` 命令不可用，改用 `npx @fission-ai/openspec validate agent-replay-data-standard`。此步骤对应 tasks.md 8.2。

- [x] **Step 4: Commit**

```bash
git add README.md
git commit -m "docs(data-standard): add project README with status and validation instructions"
```

- [x] **Step 5: 最终提交（对应 tasks.md 8.3 的收尾 commit，如尚未包含）**

确认所有产物已提交：

Run: `git status`
Expected: working tree clean

Run: `git log --oneline -15`
Expected: 看到 13 个 feature/test/docs commit，覆盖所有任务组

如还有未提交改动，补充提交：

```bash
git add -A
git commit -m "feat(data-standard): define agent-replay.json v0.1.0 schema and five-layer model"
```

archived-with: 2026-06-24-agent-replay-data-standard
---

## 自检清单（实施完成后逐项确认）

- [x] `schemas/agent-replay.schema.json` 存在，含 oneOf 9 分支（8 核心 + 1 扩展）
- [x] `schemas/events/` 下 8 个 payload schema 文件，每个 `$id` 正确
- [x] `src/validator/` 下 5 个文件：types / schema-loader / referential / tokens-placement / index
- [x] `examples/` 下 3 个样例文档全部通过 `validateDocument`
- [x] `test/fixtures/invalid/` 下 11 个负面用例 + README.md 索引
- [x] `docs/data-standard.md` 含五层模型、字段表、4 决策、3 open questions
- [x] `README.md` 含项目简介、change 状态表、运行校验说明
- [x] `npm test` 全绿（schema-loading + referential + tokens-placement + validate-document + validate-examples + negative-cases）
- [x] `npx openspec validate agent-replay-data-standard` 通过
- [x] 所有 commit 已推送（或至少本地 working tree clean）

## 风险与缓解

| 风险 | 缓解 |
|------|------|
| ajv $ref 跨文件解析失败 | Task 4 `schema-loading.test.ts` 断言所有 $ref 解析无误；payload schema 先 `addSchema` 注册 $id，再编译顶层 |
| semver regex 过严/过松 | 用标准 `^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$`；样例用 `0.1.0`，负面用例 `unknown-core-type` 不触发 semver 错误 |
| 负面用例与 spec 漂移 | 每个 fixture 在 `test/fixtures/invalid/README.md` 标注对应 spec scenario；spec 新增场景时同步增补 |
| tsx 运行 TS 测试不稳定 | 已在 package.json 配置 `node --test --import tsx`；如失败可降级为 `tsc` 编译后测 JS |
| draft-07 不支持 $ref 合并 properties | 顶层 schema 每个 coreEvent 分支内联完整 envelope 字段（已在 Task 3 注明） |

## 执行顺序依赖

```
Task 1 (脚手架) → Task 2 (payload schemas) → Task 3 (顶层 schema)
                                           ↓
Task 4 (schema-loader) ←────────────────────┘
    ↓
Task 5 (referential) ─┐
Task 6 (tokens)       ─┤
                       ↓
Task 7 (validateDocument) ──┐
                             ↓
Task 8 (examples)  → Task 10 (validate-examples test)
Task 9 (fixtures)  → Task 11 (negative-cases test)
                             ↓
Task 12 (docs) → Task 13 (README + 验证)
```

Task 5/6 可并行；Task 8/9 可并行；Task 10/11 依赖 Task 7 + 8/9。
