---
comet_change: agent-replay-data-standard
role: technical-design
canonical_spec: openspec
archived-with: 2026-06-24-agent-replay-data-standard
status: final
---

# Design Doc: agent-replay-data-standard

## 概述

本 change 定义 `agent-replay.json` v0.1.0 数据标准与五层聚合模型（Event/Action/Decision/Session/Replay），作为所有 adapter 产出、所有 backend 消费的通用契约。产物为纯 schema + 文档 + 校验器 + 测试，无运行时代码。

OpenSpec delta spec（`specs/agent-replay-schema/`、`specs/replay-event-types/`、`specs/replay-aggregation-model/`）是 canonical spec，本 Design Doc 仅补充实现层面的技术决策。

## 已确认的实现决策

5 项 brainstorming 决策及其实现含义：

### 决策 1：三层校验架构（纯 Schema + 独立校验器）

**选择**：JSON Schema 负责结构校验；跨文档引用完整性与 tokens 放置约束由独立 TS 校验器负责。

**实现**：
- `ajv.validate(topLevelSchema, doc)` — 结构：字段类型、required、oneOf type 分支、payload $ref
- `validateReferential(doc)` — 语义：action_id/decision_id/parent_event_id/event_ids 引用解析、parent_event_id 循环检测
- `validateTokensPlacement(doc)` — 语义：tokens 仅出现在 llm_call 事件上

`validateDocument(doc)` 组合三者，返回 `ValidationError[]`（空 = 有效）。

**理由**：JSON Schema 无法表达跨文档引用与 type 依赖约束。职责分离让 schema 可被任意语言消费者复用（Python/Go/Rust 各自实现 referential 校验即可），是 OTel 等标准的做法。spec 中"循环引用"场景已明确"JSON Schema 无法表达，记录为校验器责任"。

### 决策 2：每核心类型独立 payload schema 文件

**选择**：`schemas/events/<type>.schema.json` × 8 + 顶层 `schemas/agent-replay.schema.json` 用 `oneOf` 按 type 分支 $ref。

**实现**：
- 每个 payload schema 文件 <50 行，聚焦单类型
- 顶层 schema 的 event 定义用 `oneOf`：8 个核心分支（`type.const = "<type>"` + `payload.$ref`）+ 1 个扩展分支（`type` regex `^ext:[a-z0-9-]+:[a-z0-9-]+$`，`payload` freeform）
- ajv 用 `ajv.addSchema()` 预加载 8 个 payload schema，注册 `$id` 供 $ref 解析

**理由**：adapter（change #2）可单独 $ref 某个 payload schema 做单事件校验，不必加载整个顶层 schema。v0.2 增加类型时文件结构清晰。

### 决策 3：tokens 放置由独立校验器负责

**选择**：envelope 字段对所有事件共用（tokens optional）；"仅 llm_call 有 tokens"由 `validateTokensPlacement(doc)` 负责。

**实现**：
- Schema 中 event 的 `tokens` 字段为 optional object（不区分 type）
- `validateTokensPlacement` 遍历 events：若 `type === "llm_call"` 则要求 `tokens` 存在且含 input/output；若 `type !== "llm_call"` 则禁止 `tokens` 存在

**理由**：JSON Schema 的 if/then/else 难以优雅表达"某 type 禁止某字段"。独立校验器简单清晰，与决策 1 职责划分一致。

### 决策 4：Node 20 内置 test runner + ajv

**选择**：`node:test` + `node:assert` + ajv 8.x（draft-07）。

**实现**：
- `package.json` 新增 `"ajv": "^8.17.0"` devDependency、`"ajv-formats": "^3.0.1"` devDependency（ISO 8601 format）
- `"test": "node --test test/"` 脚本
- 测试文件用 `.test.ts` 后缀（v0.1 用 tsx 运行，或编译为 JS 后测——倾向 tsx 直接跑 TS，避免编译步骤）

**理由**：纯 schema 校验测试无需 Jest/Vitest 的 mock/fixture 机制。零额外测试框架依赖。

### 决策 5：负面用例落地文件

**选择**：11 个负面用例落地 `test/fixtures/invalid/*.json`，测试遍历目录断言全部校验失败。

**负面用例清单**（对应 spec scenario）：
1. `duplicate-event-id.json` — 同 session 重复 event id
2. `orphan-action-id.json` — event.action_id 指向不存在的 action
3. `orphan-decision-id.json` — event.decision_id 指向不存在的 decision
4. `orphan-parent-event-id.json` — parent_event_id 指向不存在的事件
5. `orphan-event-id-in-action.json` — action.event_ids 引用不存在的事件
6. `circular-parent.json` — A→B→A 循环
7. `llm-call-missing-tokens.json` — llm_call 缺 tokens
8. `non-llm-call-with-tokens.json` — read_file 带 tokens
9. `malformed-ext-type.json` — type 为 `ext:claude-code`（缺 name 段）
10. `unknown-core-type.json` — type 为 `not_a_type`
11. `missing-required-payload-field.json` — read_file 缺 path

**实现**：每个文件头部 JSON 注释（`// scenario: ...`，用 JSON5 或独立 `.md` 说明文件）标注对应 spec scenario。测试用 `fs.readdir` 遍历，对每个文件断言 `validateDocument` 返回非空 errors 且错误类型匹配预期。

**理由**：负面文件是活文档，adapter 作者可读、可复现。文件名即用例名，防漂移。

## 产物文件结构

```
schemas/
├── agent-replay.schema.json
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
├── index.ts                  # validateDocument(doc) = ajv + referential + tokensPlacement
├── referential.ts            # validateReferential(doc): ValidationError[]
├── tokens-placement.ts       # validateTokensPlacement(doc): ValidationError[]
└── types.ts                  # ValidationError, AgentReplayDocument 类型

examples/
├── minimal-session.json
├── claude-code-session.json
└── extension-event.json

test/
├── validate-examples.test.ts
├── negative-cases.test.ts
├── referential.test.ts
├── tokens-placement.test.ts
├── schema-loading.test.ts    # 断言 8 payload + 顶层 schema 加载、$ref 解析无误
└── fixtures/
    └── invalid/
        └── (11 个负面文件)

docs/
└── data-standard.md

README.md
package.json
tsconfig.json
```

## 校验流程

```
validateDocument(doc: unknown): ValidationError[]
  │
  ├─ 1. 结构校验
  │    ajv.validate(topLevelSchema, doc)
  │    覆盖：顶层字段、session 字段、event envelope、oneOf type 分支、payload $ref、semver regex
  │    失败 → 收集 ajv.errors
  │
  ├─ 2. 引用完整性校验
  │    validateReferential(doc)
  │    覆盖：event id 唯一、action_id/decision_id/parent_event_id/event_ids 可解析、parent 链无环
  │    失败 → 收集 referential errors
  │
  └─ 3. tokens 放置校验
       validateTokensPlacement(doc)
       覆盖：llm_call 必须有 tokens、非 llm_call 禁止 tokens
       失败 → 收集 tokens errors

  → 合并所有 errors 返回（空数组 = 有效）
```

注意：三层校验**全部执行**（非短路），返回所有错误，便于一次性反馈。

## 顶层 schema 的 type 分支

```jsonc
{
  "$id": "https://agent-replay.org/schemas/0.1.0/agent-replay.schema.json",
  "$schema": "http://json-schema.org/draft-07/schema#",
  "type": "object",
  "required": ["schema_version", "session", "events"],
  "properties": {
    "schema_version": { "type": "string", "pattern": "^(0|[1-9]\\d*)\\.(0|[1-9]\\d*)\\.(0|[1-9]\\d*)$" },
    "session": { "$ref": "#/definitions/session" },
    "events": {
      "type": "array",
      "minItems": 1,
      "items": { "$ref": "#/definitions/event" }
    },
    "actions": { "type": "array", "items": { "$ref": "#/definitions/action" } },
    "decisions": { "type": "array", "items": { "$ref": "#/definitions/decision" } }
  },
  "definitions": {
    "event": {
      "oneOf": [
        { "$ref": "#/definitions/coreEvent/read_file" },
        { "$ref": "#/definitions/coreEvent/edit_file" },
        // ... 其余 6 核心类型
        { "$ref": "#/definitions/extensionEvent" }
      ]
    },
    "coreEvent/read_file": {
      "type": "object",
      "required": ["id", "timestamp", "type", "outcome", "payload"],
      "properties": {
        "type": { "const": "read_file" },
        "payload": { "$ref": "events/read_file.schema.json#" },
        // ... envelope 字段
      }
    },
    "extensionEvent": {
      "type": "object",
      "required": ["id", "timestamp", "type", "outcome"],
      "properties": {
        "type": { "pattern": "^ext:[a-z0-9-]+:[a-z0-9-]+$" },
        "payload": { "type": "object", "additionalProperties": true },
        "payload_schema_ref": { "type": "string" }
        // ... envelope 字段
      }
    }
  }
}
```

## 关键取舍与风险

- **[取舍] 三层校验 vs 单一 schema** → 接受职责分离，标准做法
- **[取舍] 每类型独立文件 vs 单文件** → 接受文件数多，换 adapter 可单事件校验
- **[风险] ajv $ref 跨文件解析配置错误** → Mitigation: `schema-loading.test.ts` 断言所有 $ref 解析无误；预加载 8 payload schema 注册 `$id`
- **[风险] semver regex 过严/过松** → Mitigation: 标准正则 `^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$`，测试覆盖 0.1.0/1.0.0 正面与 1.0/0.1 负面
- **[风险] 负面用例与 spec 漂移** → Mitigation: 每个负面文件标注对应 spec scenario；spec 新增场景时同步增补
- **[风险] tsx 运行 TS 测试的稳定性** → Mitigation: v0.1 可降级为编译后测 JS；或用 `node --test --loader tsx`

## 测试策略

- **正面测试**：3 样例文档通过三层校验
- **负面测试**：11 fixtures 遍历，每个期望校验失败且错误类型匹配
- **校验器单元测试**：
  - `referential.test.ts`：循环（A→B→A、A→B→C→A）、孤儿引用（4 种）、event id 重复
  - `tokens-placement.test.ts`：llm_call 有 tokens（通过）、llm_call 缺 tokens（失败）、read_file 带 tokens（失败）
- **Schema 自检**：`schema-loading.test.ts` 断言顶层 + 8 payload schema 加载成功、$ref 解析无误
- **运行**：`npm test` → `node --test test/`

## Spec Patch

无。5 项实现决策不改变 delta spec 的需求或验收场景。spec 中"循环引用"场景已明确"JSON Schema 无法表达，记录为校验器责任"，与决策 1 一致。

## Open Questions（继承自 design.md，实现阶段再决）

- 正式标准化治理流程（v1.0）
- 核心类型"必需 vs 可选"分级（v0.2 `REQUIRED_FEATURES`）
- `payload_schema_ref` 格式标准（URI/相对路径/版本化）
