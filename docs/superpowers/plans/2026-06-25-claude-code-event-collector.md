---
change: claude-code-event-collector
design-doc: docs/superpowers/specs/2026-06-25-claude-code-event-collector-design.md
base-ref: 3e6ef057aafb5c1d56449570f956e298bca4d17c
archived-with: 2026-06-25-claude-code-event-collector
---

# claude-code-event-collector 实现计划

> **对 agent 工作者的要求**：必须使用 superpowers:subagent-driven-development（推荐）或 superpowers:executing-plans 来按任务执行本计划。步骤使用复选框（`- [ ]`）语法进行跟踪。

**目标**：实现 Claude Code Hook 适配器，从 Claude Code 会话采集事件并产出符合 `agent-replay.json` v0.1.0 契约的文档。

**架构**：
- 双数据源策略：Hook（工具调用）+ Transcript（LLM token 数据）
- NDJSON 状态文件：`./replay-sessions/<sid>.events.ndjson`（崩溃安全）
- 模块化设计：hook-entry、state-store、transcript-parser、normalizer、emitter
- Stop 时统一组装文档并通过 schema 校验

**技术栈**：TypeScript + Node.js + tsx + ajv

archived-with: 2026-06-25-claude-code-event-collector
---

## 全局约束

- 输出文档必须通过 `schemas/agent-replay.schema.json` v0.1.0 校验
- 使用已归档的 `validateDocument` 函数进行校验
- 事件 ID 格式：`evt_<4-digit-counter>`（如 `evt_0001`）
- session.id 优先使用 hook session_id，否则 UUIDv4
- 宽容 parser：字段缺失时使用默认值并 stderr 警告

archived-with: 2026-06-25-claude-code-event-collector
---

## 文件结构

```
src/adapters/claude-code/
├── types.ts              # RawEvent, NormalizedEvent, SessionState 类型
├── tool-mapping.ts       # 工具名映射表 + Bash 启发式
├── state-store.ts        # NDJSON append/read + session 元数据
├── transcript-parser.ts  # transcript 定位 + 解析
├── normalizer.ts         # 工具名映射 + payload shaping + outcome + ID
├── emitter.ts            # 组装文档 + ajv 校验 + 写文件
├── hook-entry.ts         # stdin → JSON → 分发到 handlers
└── index.ts              # 公共导出

test/
├── fixtures/
│   ├── transcript-full.json
│   ├── transcript-partial.json
│   ├── transcript-empty.json
│   └── hook-sequence/
├── types.test.ts
├── tool-mapping.test.ts
├── state-store.test.ts
├── transcript-parser.test.ts
├── normalizer.test.ts
├── emitter.test.ts
├── hook-entry.test.ts
└── integration.test.ts
```

archived-with: 2026-06-25-claude-code-event-collector
---

## 任务分解

### Task 1：项目脚手架

**文件**：
- 创建：`src/adapters/claude-code/` 目录
- 创建：`src/adapters/claude-code/tsconfig.json`
- 修改：`package.json`（添加依赖、脚本）

**接口**：
- 消费：无
- 产出：可构建的 TypeScript 项目基础

- [x] **步骤 1：创建目录结构**
  ```bash
  mkdir -p src/adapters/claude-code
  mkdir -p test/fixtures/hook-sequence
  ```

- [x] **步骤 2：创建 tsconfig.json**
  ```json
  {
    "compilerOptions": {
      "target": "ES2022",
      "module": "NodeNext",
      "moduleResolution": "NodeNext",
      "esModuleInterop": true,
      "strict": true,
      "skipLibCheck": true,
      "outDir": "dist",
      "rootDir": "src",
      "declaration": true
    },
    "include": ["src/**/*"],
    "exclude": ["node_modules", "dist", "test"]
  }
  ```

- [x] **步骤 3：添加依赖**
  ```bash
  npm install --save ajv typescript tsx
  npm install --save-dev @types/node
  ```

- [x] **步骤 4：配置 package.json 脚本**
  ```json
  {
    "scripts": {
      "build:claude-code": "tsc -p src/adapters/claude-code/tsconfig.json",
      "dev:claude-code": "tsx watch src/adapters/claude-code/hook-entry.ts",
      "test:claude-code": "node --test --import tsx \"test/*.test.ts\""
    }
  }
  ```

- [x] **步骤 5：验证脚手架**
  ```bash
  npm run build:claude-code  # 应该成功（空项目）
  ```

- [x] **步骤 6：提交**
  ```bash
  git add src/adapters/claude-code/tsconfig.json package.json
  git commit -m "feat: claude-code adapter project scaffold"
  ```

archived-with: 2026-06-25-claude-code-event-collector
---

### Task 2：类型定义

**文件**：
- 创建：`src/adapters/claude-code/types.ts`
- 创建：`test/types.test.ts`

**接口**：
- 消费：无
- 产出：`RawEvent`, `NormalizedEvent`, `SessionState` 类型

- [x] **步骤 1：编写类型测试（先写失败测试）**
  ```typescript
  import { describe, it } from 'node:test';
  import assert from 'node:assert';
  import type { RawEvent, NormalizedEvent, SessionState } from '../src/adapters/claude-code/types.js';

  describe('types', () => {
    it('should define RawEvent type', () => {
      const rawEvent: RawEvent = {
        phase: 'pre',
        tool_name: 'Read',
        tool_input: { file_path: '/test.ts' },
        timestamp: '2024-01-01T00:00:00.000Z',
        session_id: 'test-session'
      };
      assert.ok(rawEvent);
    });

    it('should define NormalizedEvent type', () => {
      const event: NormalizedEvent = {
        id: 'evt_0001',
        timestamp: '2024-01-01T00:00:00.000Z',
        type: 'read_file',
        outcome: 'success',
        payload: { path: '/test.ts' }
      };
      assert.ok(event);
    });

    it('should define SessionState type', () => {
      const state: SessionState = {
        id: 'test-session',
        agent: 'claude-code',
        agent_version: '1.0.0',
        model: 'claude-3-opus',
        started_at: '2024-01-01T00:00:00.000Z'
      };
      assert.ok(state);
    });
  });
  ```

- [x] **步骤 2：运行测试确认失败**
  ```bash
  npm run test:claude-code -- test/types.test.ts
  ```
  预期：失败（模块不存在）

- [x] **步骤 3：实现类型定义**
  ```typescript
  // src/adapters/claude-code/types.ts

  /**
   * Hook 原始事件（PreToolUse 或 PostToolUse）
   */
  export interface RawEvent {
    phase: 'pre' | 'post' | 'session_start' | 'stop';
    tool_name?: string;
    tool_input?: Record<string, unknown>;
    exit_code?: number;
    response?: unknown;
    timestamp: string;
    session_id?: string;
    transcript_path?: string;
    agent?: string;
    agent_version?: string;
    model?: string;
    pending_id?: string;
    [key: string]: unknown; // 允许未知字段
  }

  /**
   * 归一化后的事件（符合 agent-replay.json  schema）
   */
  export interface NormalizedEvent {
    id: string;
    timestamp: string;
    type: string;
    outcome: 'success' | 'failure' | 'cancelled';
    payload?: Record<string, unknown>;
    action_id?: string;
    decision_id?: string;
    parent_event_id?: string;
    tokens?: {
      input: number;
      output: number;
      cache_read?: number;
      cache_write?: number;
      cost_usd?: number;
    };
  }

  /**
   * Session 状态
   */
  export interface SessionState {
    id: string;
    agent: string;
    agent_version: string;
    model: string;
    started_at: string;
    ended_at?: string;
    goal?: string;
    transcript_path?: string;
  }

  /**
   * LLM call 从 transcript 解析出的原始数据
   */
  export interface TranscriptLLMCall {
    timestamp: string;
    input_tokens: number;
    output_tokens: number;
    cache_read_tokens?: number;
    cache_write_tokens?: number;
    cost_usd?: number;
  }

  /**
   * Transcript 解析结果
   */
  export interface TranscriptParseResult {
    goal?: string;
    llm_calls: TranscriptLLMCall[];
  }
  ```

- [x] **步骤 4：运行测试确认通过**
  ```bash
  npm run test:claude-code -- test/types.test.ts
  ```
  预期：通过

- [x] **步骤 5：提交**
  ```bash
  git add src/adapters/claude-code/types.ts test/types.test.ts
  git commit -m "feat: add type definitions for claude-code adapter"
  ```

archived-with: 2026-06-25-claude-code-event-collector
---

### Task 3：工具映射表

**文件**：
- 创建：`src/adapters/claude-code/tool-mapping.ts`
- 创建：`test/tool-mapping.test.ts`

**接口**：
- 消费：`types.ts` 中的类型
- 产出：`mapToolName()`, `isTestCommand()` 函数

- [x] **步骤 1：编写工具映射测试**
  ```typescript
  import { describe, it } from 'node:test';
  import assert from 'node:assert';
  import { mapToolName, isTestCommand } from '../src/adapters/claude-code/tool-mapping.js';

  describe('tool-mapping', () => {
    describe('mapToolName', () => {
      it('should map Read to read_file', () => {
        assert.strictEqual(mapToolName('Read'), 'read_file');
      });

      it('should map Edit to edit_file', () => {
        assert.strictEqual(mapToolName('Edit'), 'edit_file');
      });

      it('should map Write to edit_file', () => {
        assert.strictEqual(mapToolName('Write'), 'edit_file');
      });

      it('should map Glob to search_code', () => {
        assert.strictEqual(mapToolName('Glob'), 'search_code');
      });

      it('should map Grep to search_code', () => {
        assert.strictEqual(mapToolName('Grep'), 'search_code');
      });

      it('should map WebFetch to open_browser', () => {
        assert.strictEqual(mapToolName('WebFetch'), 'open_browser');
      });

      it('should map WebSearch to open_browser', () => {
        assert.strictEqual(mapToolName('WebSearch'), 'open_browser');
      });

      it('should map Task to extension type', () => {
        assert.strictEqual(mapToolName('Task'), 'ext:claude-code:task');
      });

      it('should map Plan to extension type', () => {
        assert.strictEqual(mapToolName('Plan'), 'ext:claude-code:plan-tool');
      });

      it('should map unknown tools to extension type', () => {
        assert.strictEqual(mapToolName('UnknownTool'), 'ext:claude-code:unknowntool');
      });

      it('should handle empty tool name', () => {
        assert.strictEqual(mapToolName(''), 'ext:claude-code:');
      });
    });

    describe('isTestCommand', () => {
      it('should detect npm test', () => {
        assert.strictEqual(isTestCommand('npm test'), true);
      });

      it('should detect npx jest', () => {
        assert.strictEqual(isTestCommand('npx jest'), true);
      });

      it('should detect pytest', () => {
        assert.strictEqual(isTestCommand('pytest tests/'), true);
      });

      it('should detect cargo test', () => {
        assert.strictEqual(isTestCommand('cargo test --release'), true);
      });

      it('should detect go test', () => {
        assert.strictEqual(isTestCommand('go test ./...'), true);
      });

      it('should not detect regular commands', () => {
        assert.strictEqual(isTestCommand('npm install'), false);
        assert.strictEqual(isTestCommand('node script.js'), false);
        assert.strictEqual(isTestCommand('ls -la'), false);
      });

      it('should handle empty command', () => {
        assert.strictEqual(isTestCommand(''), false);
      });
    });
  });
  ```

- [x] **步骤 2：运行测试确认失败**
  ```bash
  npm run test:claude-code -- test/tool-mapping.test.ts
  ```
  预期：失败

- [x] **步骤 3：实现工具映射**
  ```typescript
  // src/adapters/claude-code/tool-mapping.ts

  const TOOL_MAPPING: Record<string, string> = {
    Read: 'read_file',
    Edit: 'edit_file',
    Write: 'edit_file',
    Glob: 'search_code',
    Grep: 'search_code',
    WebFetch: 'open_browser',
    WebSearch: 'open_browser',
    Task: 'ext:claude-code:task',
    Plan: 'ext:claude-code:plan-tool'
  };

  const TEST_COMMAND_PATTERNS = [
    /(^|\s)npm test(\s|$)/,
    /(^|\s)npx jest(\s|$)/,
    /(^|\s)pytest(\s|$)/,
    /(^|\s)cargo test(\s|$)/,
    /(^|\s)go test(\s|$)/
  ];

  /**
   * 将 Claude Code 工具名映射到 agent-replay 事件类型
   */
  export function mapToolName(toolName: string | undefined): string {
    if (!toolName) return 'ext:claude-code:unknown';
    
    const mapped = TOOL_MAPPING[toolName];
    if (mapped) return mapped;
    
    // 未知工具：转小写并生成扩展类型
    return `ext:claude-code:${toolName.toLowerCase()}`;
  }

  /**
   * 判断 Bash 命令是否为测试命令
   */
  export function isTestCommand(command: string | undefined): boolean {
    if (!command) return false;
    return TEST_COMMAND_PATTERNS.some(pattern => pattern.test(command));
  }

  /**
   * 获取 Bash 命令的事件类型（run_test 或 call_api）
   */
  export function getBashEventType(command: string | undefined): string {
    return isTestCommand(command) ? 'run_test' : 'call_api';
  }
  ```

- [x] **步骤 4：运行测试确认通过**
  ```bash
  npm run test:claude-code -- test/tool-mapping.test.ts
  ```
  预期：通过

- [x] **步骤 5：提交**
  ```bash
  git add src/adapters/claude-code/tool-mapping.ts test/tool-mapping.test.ts
  git commit -m "feat: implement tool name mapping table"
  ```

archived-with: 2026-06-25-claude-code-event-collector
---

### Task 4：状态存储

**文件**：
- 创建：`src/adapters/claude-code/state-store.ts`
- 创建：`test/state-store.test.ts`

**接口**：
- 消费：`types.ts` 中的 `RawEvent`, `SessionState`
- 产出：`appendEvent()`, `readAllEvents()`, `writeSessionMeta()`, `readSessionMeta()`

- [x] **步骤 1：编写状态存储测试**
  ```typescript
  import { describe, it, before, after } from 'node:test';
  import assert from 'node:assert';
  import fs from 'node:fs';
  import path from 'node:path';
  import os from 'node:os';
  import { appendEvent, readAllEvents, writeSessionMeta, readSessionMeta } from '../src/adapters/claude-code/state-store.js';
  import type { RawEvent, SessionState } from '../src/adapters/claude-code/types.js';

  describe('state-store', () => {
    let tempDir: string;
    let originalCwd: string;

    before(() => {
      originalCwd = process.cwd();
      tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'state-store-test-'));
      process.chdir(tempDir);
    });

    after(() => {
      process.chdir(originalCwd);
      fs.rmSync(tempDir, { recursive: true, force: true });
    });

    it('should write and read session meta', () => {
      const session: SessionState = {
        id: 'test-session-1',
        agent: 'claude-code',
        agent_version: '1.0.0',
        model: 'claude-3-opus',
        started_at: '2024-01-01T00:00:00.000Z'
      };

      writeSessionMeta(session);
      const readBack = readSessionMeta('test-session-1');
      assert.deepStrictEqual(readBack, session);
    });

    it('should append and read raw events', () => {
      const sessionId = 'test-session-2';
      const event1: RawEvent = {
        phase: 'pre',
        tool_name: 'Read',
        tool_input: { file_path: '/test.ts' },
        timestamp: '2024-01-01T00:00:01.000Z',
        session_id: sessionId
      };
      const event2: RawEvent = {
        phase: 'post',
        tool_name: 'Read',
        exit_code: 0,
        timestamp: '2024-01-01T00:00:02.000Z',
        session_id: sessionId
      };

      appendEvent(sessionId, event1);
      appendEvent(sessionId, event2);

      const events = readAllEvents(sessionId);
      assert.strictEqual(events.length, 2);
      assert.deepStrictEqual(events[0], event1);
      assert.deepStrictEqual(events[1], event2);
    });

    it('should return empty array for non-existent session', () => {
      const events = readAllEvents('non-existent-session');
      assert.deepStrictEqual(events, []);
    });

    it('should return undefined for non-existent session meta', () => {
      const meta = readSessionMeta('non-existent-session');
      assert.strictEqual(meta, undefined);
    });
  });
  ```

- [x] **步骤 2：运行测试确认失败**
  ```bash
  npm run test:claude-code -- test/state-store.test.ts
  ```
  预期：失败

- [x] **步骤 3：实现状态存储**
  ```typescript
  // src/adapters/claude-code/state-store.ts

  import fs from 'node:fs';
  import path from 'node:path';
  import type { RawEvent, SessionState } from './types.js';

  const REPLAY_SESSIONS_DIR = './replay-sessions';

  function ensureSessionsDir(): void {
    if (!fs.existsSync(REPLAY_SESSIONS_DIR)) {
      fs.mkdirSync(REPLAY_SESSIONS_DIR, { recursive: true });
    }
  }

  function getEventsPath(sessionId: string): string {
    return path.join(REPLAY_SESSIONS_DIR, `${sessionId}.events.ndjson`);
  }

  function getSessionMetaPath(sessionId: string): string {
    return path.join(REPLAY_SESSIONS_DIR, `${sessionId}.session.json`);
  }

  /**
   * 追加原始事件到 NDJSON 文件
   */
  export function appendEvent(sessionId: string, event: RawEvent): void {
    ensureSessionsDir();
    const eventsPath = getEventsPath(sessionId);
    const line = JSON.stringify(event) + '\n';
    fs.appendFileSync(eventsPath, line, 'utf8');
  }

  /**
   * 读取所有原始事件
   */
  export function readAllEvents(sessionId: string): RawEvent[] {
    const eventsPath = getEventsPath(sessionId);
    if (!fs.existsSync(eventsPath)) {
      return [];
    }

    const content = fs.readFileSync(eventsPath, 'utf8');
    const lines = content.trim().split('\n').filter(line => line.trim());
    return lines.map(line => JSON.parse(line) as RawEvent);
  }

  /**
   * 写入 session 元数据
   */
  export function writeSessionMeta(session: SessionState): void {
    ensureSessionsDir();
    const metaPath = getSessionMetaPath(session.id);
    fs.writeFileSync(metaPath, JSON.stringify(session, null, 2), 'utf8');
  }

  /**
   * 读取 session 元数据
   */
  export function readSessionMeta(sessionId: string): SessionState | undefined {
    const metaPath = getSessionMetaPath(sessionId);
    if (!fs.existsSync(metaPath)) {
      return undefined;
    }
    const content = fs.readFileSync(metaPath, 'utf8');
    return JSON.parse(content) as SessionState;
  }

  /**
   * 删除 session 状态文件（清理用）
   */
  export function cleanupSession(sessionId: string): void {
    const eventsPath = getEventsPath(sessionId);
    const metaPath = getSessionMetaPath(sessionId);
    
    if (fs.existsSync(eventsPath)) fs.unlinkSync(eventsPath);
    if (fs.existsSync(metaPath)) fs.unlinkSync(metaPath);
  }
  ```

- [x] **步骤 4：运行测试确认通过**
  ```bash
  npm run test:claude-code -- test/state-store.test.ts
  ```
  预期：通过

- [x] **步骤 5：提交**
  ```bash
  git add src/adapters/claude-code/state-store.ts test/state-store.test.ts
  git commit -m "feat: implement NDJSON state store"
  ```

archived-with: 2026-06-25-claude-code-event-collector
---

### Task 5：Transcript 解析器

**文件**：
- 创建：`src/adapters/claude-code/transcript-parser.ts`
- 创建：`test/transcript-parser.test.ts`
- 创建：`test/fixtures/transcript-full.json`
- 创建：`test/fixtures/transcript-partial.json`
- 创建：`test/fixtures/transcript-empty.json`

**接口**：
- 消费：`types.ts` 中的 `TranscriptParseResult`
- 产出：`parseTranscript()`, `extractGoal()` 函数

- [x] **步骤 1：创建测试 fixtures**
  ```json
  // test/fixtures/transcript-full.json
  {
    "messages": [
      {
        "role": "user",
        "content": "Implement a login page with email and password fields. The page should validate inputs and show error messages. This is a long goal that should be truncated to 500 characters. Let's add more text to make sure it exceeds the limit. More text here. And even more. Still more. Okay, that should be enough.",
        "timestamp": "2024-01-01T00:00:00.000Z"
      },
      {
        "role": "assistant",
        "content": "I'll help you implement a login page...",
        "timestamp": "2024-01-01T00:00:01.000Z",
        "usage": {
          "input_tokens": 150,
          "output_tokens": 200,
          "cache_creation_input_tokens": 50,
          "cache_read_input_tokens": 30,
          "cost_usd": 0.00123
        }
      },
      {
        "role": "assistant",
        "content": "Let me check the existing files...",
        "timestamp": "2024-01-01T00:00:02.000Z",
        "usage": {
          "input_tokens": 100,
          "output_tokens": 50
        }
      }
    ]
  }
  ```

  ```json
  // test/fixtures/transcript-partial.json
  {
    "messages": [
      {
        "role": "assistant",
        "content": "Hello!",
        "timestamp": "2024-01-01T00:00:00.000Z",
        "usage": {
          "input_tokens": 10,
          "output_tokens": 5
        }
      }
    ]
  }
  ```

  ```json
  // test/fixtures/transcript-empty.json
  {
    "messages": []
  }
  ```

- [x] **步骤 2：编写 transcript parser 测试**
  ```typescript
  import { describe, it } from 'node:test';
  import assert from 'node:assert';
  import path from 'node:path';
  import { parseTranscript, extractGoal, truncateGoal } from '../src/adapters/claude-code/transcript-parser.js';

  const FIXTURES_DIR = path.join('test', 'fixtures');

  describe('transcript-parser', () => {
    describe('truncateGoal', () => {
      it('should truncate long goal to 500 chars', () => {
        const longGoal = 'x'.repeat(1000);
        const truncated = truncateGoal(longGoal);
        assert.strictEqual(truncated.length, 500);
      });

      it('should not truncate short goal', () => {
        const shortGoal = 'Implement login page';
        const truncated = truncateGoal(shortGoal);
        assert.strictEqual(truncated, shortGoal);
      });

      it('should handle undefined', () => {
        const truncated = truncateGoal(undefined);
        assert.strictEqual(truncated, undefined);
      });
    });

    describe('extractGoal', () => {
      it('should extract goal from first user message', () => {
        const transcript = {
          messages: [
            { role: 'user', content: 'Implement login page', timestamp: '2024-01-01T00:00:00.000Z' },
            { role: 'assistant', content: 'Okay', timestamp: '2024-01-01T00:00:01.000Z' }
          ]
        };
        const goal = extractGoal(transcript);
        assert.strictEqual(goal, 'Implement login page');
      });

      it('should return undefined if no user messages', () => {
        const transcript = {
          messages: [
            { role: 'assistant', content: 'Okay', timestamp: '2024-01-01T00:00:00.000Z' }
          ]
        };
        const goal = extractGoal(transcript);
        assert.strictEqual(goal, undefined);
      });

      it('should return undefined if empty messages', () => {
        const transcript = { messages: [] };
        const goal = extractGoal(transcript);
        assert.strictEqual(goal, undefined);
      });
    });

    describe('parseTranscript', () => {
      it('should parse full transcript with goal and LLM calls', () => {
        const result = parseTranscript(path.join(FIXTURES_DIR, 'transcript-full.json'));
        assert.ok(result.goal);
        assert.strictEqual(result.goal!.length, 500);
        assert.strictEqual(result.llm_calls.length, 2);
        
        // 第一个 LLM call（完整 token 数据）
        assert.strictEqual(result.llm_calls[0].input_tokens, 150);
        assert.strictEqual(result.llm_calls[0].output_tokens, 200);
        assert.strictEqual(result.llm_calls[0].cache_read_tokens, 30);
        assert.strictEqual(result.llm_calls[0].cache_write_tokens, 50);
        assert.strictEqual(result.llm_calls[0].cost_usd, 0.00123);
        
        // 第二个 LLM call（部分 token 数据）
        assert.strictEqual(result.llm_calls[1].input_tokens, 100);
        assert.strictEqual(result.llm_calls[1].output_tokens, 50);
        assert.strictEqual(result.llm_calls[1].cache_read_tokens, undefined);
        assert.strictEqual(result.llm_calls[1].cache_write_tokens, undefined);
        assert.strictEqual(result.llm_calls[1].cost_usd, undefined);
      });

      it('should parse partial transcript without goal', () => {
        const result = parseTranscript(path.join(FIXTURES_DIR, 'transcript-partial.json'));
        assert.strictEqual(result.goal, undefined);
        assert.strictEqual(result.llm_calls.length, 1);
      });

      it('should parse empty transcript', () => {
        const result = parseTranscript(path.join(FIXTURES_DIR, 'transcript-empty.json'));
        assert.strictEqual(result.goal, undefined);
        assert.strictEqual(result.llm_calls.length, 0);
      });

      it('should return empty result for non-existent file', () => {
        const result = parseTranscript(path.join(FIXTURES_DIR, 'non-existent.json'));
        assert.strictEqual(result.goal, undefined);
        assert.strictEqual(result.llm_calls.length, 0);
      });
    });
  });
  ```

- [x] **步骤 3：运行测试确认失败**
  ```bash
  npm run test:claude-code -- test/transcript-parser.test.ts
  ```
  预期：失败

- [x] **步骤 4：实现 transcript parser**
  ```typescript
  // src/adapters/claude-code/transcript-parser.ts

  import fs from 'node:fs';
  import type { TranscriptParseResult, TranscriptLLMCall } from './types.js';

  const GOAL_MAX_LENGTH = 500;

  interface TranscriptMessage {
    role: 'user' | 'assistant' | 'system';
    content: string;
    timestamp: string;
    usage?: {
      input_tokens: number;
      output_tokens: number;
      cache_creation_input_tokens?: number;
      cache_read_input_tokens?: number;
      cost_usd?: number;
    };
    [key: string]: unknown; // 允许未知字段
  }

  interface TranscriptData {
    messages: TranscriptMessage[];
    [key: string]: unknown; // 允许未知字段
  }

  /**
   * 截断 goal 到 500 字符
   */
  export function truncateGoal(goal: string | undefined): string | undefined {
    if (!goal) return undefined;
    if (goal.length <= GOAL_MAX_LENGTH) return goal;
    return goal.slice(0, GOAL_MAX_LENGTH);
  }

  /**
   * 从 transcript 中提取 goal（第一条 user message）
   */
  export function extractGoal(transcript: TranscriptData): string | undefined {
    const firstUserMessage = transcript.messages.find(m => m.role === 'user');
    return truncateGoal(firstUserMessage?.content);
  }

  /**
   * 从 transcript 中提取 LLM calls
   */
  function extractLLMCalls(transcript: TranscriptData): TranscriptLLMCall[] {
    const calls: TranscriptLLMCall[] = [];
    
    for (const message of transcript.messages) {
      if (message.role === 'assistant' && message.usage) {
        calls.push({
          timestamp: message.timestamp,
          input_tokens: message.usage.input_tokens,
          output_tokens: message.usage.output_tokens,
          cache_read_tokens: message.usage.cache_read_input_tokens,
          cache_write_tokens: message.usage.cache_creation_input_tokens,
          cost_usd: message.usage.cost_usd
        });
      }
    }
    
    return calls;
  }

  /**
   * 解析 transcript 文件
   */
  export function parseTranscript(filePath: string | undefined): TranscriptParseResult {
    const result: TranscriptParseResult = {
      goal: undefined,
      llm_calls: []
    };

    if (!filePath) {
      return result;
    }

    if (!fs.existsSync(filePath)) {
      console.warn(`[transcript-parser] Transcript file not found: ${filePath}`);
      return result;
    }

    try {
      const content = fs.readFileSync(filePath, 'utf8');
      const transcript = JSON.parse(content) as TranscriptData;
      
      result.goal = extractGoal(transcript);
      result.llm_calls = extractLLMCalls(transcript);
    } catch (error) {
      console.warn(`[transcript-parser] Failed to parse transcript: ${error}`);
    }

    return result;
  }
  ```

- [x] **步骤 5：运行测试确认通过**
  ```bash
  npm run test:claude-code -- test/transcript-parser.test.ts
  ```
  预期：通过

- [x] **步骤 6：提交**
  ```bash
  git add src/adapters/claude-code/transcript-parser.ts test/transcript-parser.test.ts test/fixtures/transcript-*.json
  git commit -m "feat: implement transcript parser"
  ```

archived-with: 2026-06-25-claude-code-event-collector
---

### Task 6：Normalizer（归一化器）

**文件**：
- 创建：`src/adapters/claude-code/normalizer.ts`
- 创建：`test/normalizer.test.ts`

**接口**：
- 消费：`types.ts`、`tool-mapping.ts`、`transcript-parser.ts`
- 产出：`normalizeEvents()`, `pairPrePostEvents()`, `computeDiff()` 函数

- [x] **步骤 1：编写 normalizer 测试**
  ```typescript
  import { describe, it } from 'node:test';
  import assert from 'node:assert';
  import { normalizeEvents, pairPrePostEvents, computeDiff, assignEventIds, deriveOutcome } from '../src/adapters/claude-code/normalizer.js';
  import type { RawEvent, NormalizedEvent } from '../src/adapters/claude-code/types.js';

  describe('normalizer', () => {
    describe('computeDiff', () => {
      it('should compute unified diff from old and new strings', () => {
        const oldStr = 'line1\nline2\nline3';
        const newStr = 'line1\nmodified\nline3';
        const diff = computeDiff(oldStr, newStr);
        assert.ok(diff.includes('-line2'));
        assert.ok(diff.includes('+modified'));
      });

      it('should handle empty strings', () => {
        const diff = computeDiff('', 'content');
        assert.ok(diff.includes('+content'));
      });
    });

    describe('deriveOutcome', () => {
      it('should derive success from exit code 0', () => {
        assert.strictEqual(deriveOutcome(0), 'success');
      });

      it('should derive failure from non-zero exit code', () => {
        assert.strictEqual(deriveOutcome(1), 'failure');
        assert.strictEqual(deriveOutcome(-1), 'failure');
      });

      it('should default to success for undefined exit code', () => {
        assert.strictEqual(deriveOutcome(undefined), 'success');
      });
    });

    describe('pairPrePostEvents', () => {
      it('should pair pre and post events', () => {
        const events: RawEvent[] = [
          { phase: 'pre', tool_name: 'Read', tool_input: { file_path: '/a.ts' }, timestamp: '2024-01-01T00:00:01.000Z' },
          { phase: 'post', tool_name: 'Read', exit_code: 0, timestamp: '2024-01-01T00:00:02.000Z' },
          { phase: 'pre', tool_name: 'Edit', tool_input: { file_path: '/b.ts' }, timestamp: '2024-01-01T00:00:03.000Z' }
        ];

        const pairs = pairPrePostEvents(events);
        assert.strictEqual(pairs.length, 2);
        assert.ok(pairs[0].pre);
        assert.ok(pairs[0].post);
        assert.ok(pairs[1].pre);
        assert.strictEqual(pairs[1].post, undefined); // cancelled
      });
    });

    describe('assignEventIds', () => {
      it('should assign sequential evt_NNNN ids', () => {
        const events: NormalizedEvent[] = [
          { id: '', timestamp: '2024-01-01T00:00:01.000Z', type: 'read_file', outcome: 'success' },
          { id: '', timestamp: '2024-01-01T00:00:02.000Z', type: 'edit_file', outcome: 'success' }
        ];

        const assigned = assignEventIds(events);
        assert.strictEqual(assigned[0].id, 'evt_0001');
        assert.strictEqual(assigned[1].id, 'evt_0002');
      });
    });

    describe('normalizeEvents', () => {
      it('should normalize read_file event', () => {
        const preEvent: RawEvent = {
          phase: 'pre',
          tool_name: 'Read',
          tool_input: { file_path: '/test.ts' },
          timestamp: '2024-01-01T00:00:00.000Z'
        };
        const postEvent: RawEvent = {
          phase: 'post',
          tool_name: 'Read',
          exit_code: 0,
          timestamp: '2024-01-01T00:00:01.000Z'
        };

        const normalized = normalizeEvents([preEvent, postEvent], []);
        assert.strictEqual(normalized.length, 1);
        assert.strictEqual(normalized[0].type, 'read_file');
        assert.deepStrictEqual(normalized[0].payload, { path: '/test.ts' });
      });

      it('should normalize edit_file event with diff', () => {
        const preEvent: RawEvent = {
          phase: 'pre',
          tool_name: 'Edit',
          tool_input: {
            file_path: '/test.ts',
            old_string: 'const x = 1;',
            new_string: 'const x = 2;'
          },
          timestamp: '2024-01-01T00:00:00.000Z'
        };
        const postEvent: RawEvent = {
          phase: 'post',
          tool_name: 'Edit',
          exit_code: 0,
          timestamp: '2024-01-01T00:00:01.000Z'
        };

        const normalized = normalizeEvents([preEvent, postEvent], []);
        assert.strictEqual(normalized[0].type, 'edit_file');
        assert.ok((normalized[0].payload as any).path);
        assert.ok((normalized[0].payload as any).diff);
      });

      it('should normalize run_test event', () => {
        const preEvent: RawEvent = {
          phase: 'pre',
          tool_name: 'Bash',
          tool_input: { command: 'npm test' },
          timestamp: '2024-01-01T00:00:00.000Z'
        };
        const postEvent: RawEvent = {
          phase: 'post',
          tool_name: 'Bash',
          exit_code: 0,
          timestamp: '2024-01-01T00:00:01.000Z'
        };

        const normalized = normalizeEvents([preEvent, postEvent], []);
        assert.strictEqual(normalized[0].type, 'run_test');
        assert.deepStrictEqual(normalized[0].payload, { command: 'npm test', exit_code: 0 });
      });

      it('should normalize call_api event for non-test Bash', () => {
        const preEvent: RawEvent = {
          phase: 'pre',
          tool_name: 'Bash',
          tool_input: { command: 'npm install' },
          timestamp: '2024-01-01T00:00:00.000Z'
        };
        const postEvent: RawEvent = {
          phase: 'post',
          tool_name: 'Bash',
          exit_code: 0,
          timestamp: '2024-01-01T00:00:01.000Z'
        };

        const normalized = normalizeEvents([preEvent, postEvent], []);
        assert.strictEqual(normalized[0].type, 'call_api');
        assert.deepStrictEqual(normalized[0].payload, { endpoint: 'bash', method: 'POST', status_code: 0 });
      });

      it('should mark unpaired pre events as cancelled', () => {
        const preEvent: RawEvent = {
          phase: 'pre',
          tool_name: 'Read',
          tool_input: { file_path: '/test.ts' },
          timestamp: '2024-01-01T00:00:00.000Z'
        };

        const normalized = normalizeEvents([preEvent], []);
        assert.strictEqual(normalized.length, 1);
        assert.strictEqual(normalized[0].outcome, 'cancelled');
      });
    });
  });
  ```

- [x] **步骤 2：运行测试确认失败**
  ```bash
  npm run test:claude-code -- test/normalizer.test.ts
  ```
  预期：失败

- [x] **步骤 3：实现 normalizer**
  ```typescript
  // src/adapters/claude-code/normalizer.ts

  import { mapToolName, getBashEventType } from './tool-mapping.js';
  import type { RawEvent, NormalizedEvent, TranscriptLLMCall } from './types.js';

  interface PrePostPair {
    pre: RawEvent;
    post?: RawEvent;
  }

  /**
   * 计算 unified diff（简化版）
   */
  export function computeDiff(oldStr: string | undefined, newStr: string | undefined): string {
    const oldLines = (oldStr || '').split('\n');
    const newLines = (newStr || '').split('\n');
    
    const diffLines: string[] = [];
    diffLines.push('--- old');
    diffLines.push('+++ new');
    
    // 简化的 diff：只显示全部行，标记差异
    const maxLines = Math.max(oldLines.length, newLines.length);
    for (let i = 0; i < maxLines; i++) {
      const oldLine = oldLines[i];
      const newLine = newLines[i];
      
      if (oldLine === newLine) {
        diffLines.push(` ${oldLine || ''}`);
      } else {
        if (oldLine !== undefined) diffLines.push(`-${oldLine}`);
        if (newLine !== undefined) diffLines.push(`+${newLine}`);
      }
    }
    
    return diffLines.join('\n');
  }

  /**
   * 从 exit code 派生 outcome
   */
  export function deriveOutcome(exitCode: number | undefined): 'success' | 'failure' | 'cancelled' {
    if (exitCode === undefined) return 'success';
    return exitCode === 0 ? 'success' : 'failure';
  }

  /**
   * 配对 PreToolUse 和 PostToolUse 事件
   */
  export function pairPrePostEvents(events: RawEvent[]): PrePostPair[] {
    const pairs: PrePostPair[] = [];
    const pendingPres: RawEvent[] = [];

    for (const event of events) {
      if (event.phase === 'pre') {
        pendingPres.push(event);
      } else if (event.phase === 'post') {
        // 找到匹配的 pre（同 tool_name，最近的）
        const preIndex = pendingPres.findLastIndex(p => p.tool_name === event.tool_name);
        if (preIndex !== -1) {
          pairs.push({
            pre: pendingPres[preIndex],
            post: event
          });
          pendingPres.splice(preIndex, 1);
        }
      }
    }

    // 未配对的 pre 标记为 cancelled
    for (const pre of pendingPres) {
      pairs.push({ pre, post: undefined });
    }

    // 按时间排序
    pairs.sort((a, b) => a.pre.timestamp.localeCompare(b.pre.timestamp));
    return pairs;
  }

  /**
   * 分配顺序 event ID
   */
  export function assignEventIds(events: NormalizedEvent[]): NormalizedEvent[] {
    return events.map((event, index) => ({
      ...event,
      id: `evt_${String(index + 1).padStart(4, '0')}`
    }));
  }

  /**
   * 塑造 payload（按事件类型）
   */
  function shapePayload(eventType: string, pre: RawEvent, post?: RawEvent): Record<string, unknown> {
    const toolInput = pre.tool_input || {};
    
    switch (eventType) {
      case 'read_file':
        return {
          path: (toolInput as any).file_path || '',
          bytes: typeof (toolInput as any).content === 'string' 
            ? (toolInput as any).content.length 
            : undefined
        };

      case 'edit_file':
        return {
          path: (toolInput as any).file_path || '',
          diff: computeDiff((toolInput as any).old_string, (toolInput as any).new_string)
        };

      case 'search_code':
        return {
          query: (toolInput as any).pattern || (toolInput as any).query || '',
          scope: (toolInput as any).path || undefined
        };

      case 'run_test':
        return {
          command: (toolInput as any).command || '',
          exit_code: post?.exit_code
        };

      case 'open_browser':
        return {
          url: (toolInput as any).url || '',
          purpose: (toolInput as any).purpose || undefined
        };

      case 'call_api':
        return {
          endpoint: 'bash',
          method: 'POST',
          status_code: post?.exit_code
        };

      default:
        // 扩展类型：透传原始 input
        return { ...toolInput };
    }
  }

  /**
   * 从 transcript LLM calls 创建 llm_call 事件
   */
  function createLLMCallEvents(llmCalls: TranscriptLLMCall[]): NormalizedEvent[] {
    return llmCalls.map(call => ({
      id: '', // 稍后分配
      timestamp: call.timestamp,
      type: 'llm_call',
      outcome: 'success',
      payload: undefined, // llm_call 不需要 payload
      tokens: {
        input: call.input_tokens,
        output: call.output_tokens,
        cache_read: call.cache_read_tokens,
        cache_write: call.cache_write_tokens,
        cost_usd: call.cost_usd
      }
    }));
  }

  /**
   * 归一化所有事件
   */
  export function normalizeEvents(rawEvents: RawEvent[], llmCalls: TranscriptLLMCall[]): NormalizedEvent[] {
    // 1. 配对 pre/post 事件
    const pairs = pairPrePostEvents(rawEvents.filter(e => e.phase === 'pre' || e.phase === 'post'));

    // 2. 从配对创建归一化事件
    const normalizedFromHooks: NormalizedEvent[] = pairs.map(pair => {
      const toolName = pair.pre.tool_name || '';
      let eventType = mapToolName(toolName);
      
      // Bash 特殊处理
      if (toolName === 'Bash') {
        const command = (pair.pre.tool_input as any)?.command;
        eventType = getBashEventType(command);
      }

      const outcome = pair.post 
        ? deriveOutcome(pair.post.exit_code)
        : 'cancelled';

      return {
        id: '',
        timestamp: pair.pre.timestamp,
        type: eventType,
        outcome,
        payload: shapePayload(eventType, pair.pre, pair.post)
      };
    });

    // 3. 创建 llm_call 事件
    const llmCallEvents = createLLMCallEvents(llmCalls);

    // 4. 合并所有事件并按时间排序
    const allEvents = [...normalizedFromHooks, ...llmCallEvents];
    allEvents.sort((a, b) => a.timestamp.localeCompare(b.timestamp));

    // 5. 分配顺序 ID
    return assignEventIds(allEvents);
  }
  ```

- [x] **步骤 4：运行测试确认通过**
  ```bash
  npm run test:claude-code -- test/normalizer.test.ts
  ```
  预期：通过

- [x] **步骤 5：提交**
  ```bash
  git add src/adapters/claude-code/normalizer.ts test/normalizer.test.ts
  git commit -m "feat: implement event normalizer"
  ```

archived-with: 2026-06-25-claude-code-event-collector
---

### Task 7：Emitter（文档生成器）

**文件**：
- 创建：`src/adapters/claude-code/emitter.ts`
- 创建：`test/emitter.test.ts`

**接口**：
- 消费：`types.ts`、`normalizer.ts`、`../../../src/validator/index.ts`
- 产出：`emitDocument()`, `assembleDocument()` 函数

- [x] **步骤 1：编写 emitter 测试**
  ```typescript
  import { describe, it, before, after } from 'node:test';
  import assert from 'node:assert';
  import fs from 'node:fs';
  import path from 'node:path';
  import os from 'node:os';
  import { emitDocument, assembleDocument } from '../src/adapters/claude-code/emitter.js';
  import type { SessionState, NormalizedEvent } from '../src/adapters/claude-code/types.js';

  describe('emitter', () => {
    let tempDir: string;
    let originalCwd: string;

    before(() => {
      originalCwd = process.cwd();
      tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'emitter-test-'));
      process.chdir(tempDir);
    });

    after(() => {
      process.chdir(originalCwd);
      fs.rmSync(tempDir, { recursive: true, force: true });
    });

    const sampleSession: SessionState = {
      id: 'test-session',
      agent: 'claude-code',
      agent_version: '1.0.0',
      model: 'claude-3-opus',
      started_at: '2024-01-01T00:00:00.000Z',
      ended_at: '2024-01-01T00:10:00.000Z',
      goal: 'Implement login page'
    };

    const sampleEvents: NormalizedEvent[] = [
      {
        id: 'evt_0001',
        timestamp: '2024-01-01T00:00:01.000Z',
        type: 'read_file',
        outcome: 'success',
        payload: { path: '/package.json' }
      }
    ];

    describe('assembleDocument', () => {
      it('should assemble valid document', () => {
        const doc = assembleDocument(sampleSession, sampleEvents);
        assert.strictEqual(doc.schema_version, '0.1.0');
        assert.deepStrictEqual(doc.session, sampleSession);
        assert.deepStrictEqual(doc.events, sampleEvents);
      });
    });

    describe('emitDocument', () => {
      it('should emit valid document to file', () => {
        const result = emitDocument(sampleSession, sampleEvents);
        assert.strictEqual(result.success, true);
        
        const outputPath = path.join('replay-sessions', 'test-session.agent-replay.json');
        assert.ok(fs.existsSync(outputPath));
        
        const content = fs.readFileSync(outputPath, 'utf8');
        const writtenDoc = JSON.parse(content);
        assert.strictEqual(writtenDoc.schema_version, '0.1.0');
      });

      it('should reject document without events', () => {
        const result = emitDocument(sampleSession, []);
        assert.strictEqual(result.success, false);
        assert.ok(result.errors.length > 0);
      });
    });
  });
  ```

- [x] **步骤 2：运行测试确认失败**
  ```bash
  npm run test:claude-code -- test/emitter.test.ts
  ```
  预期：失败

- [x] **步骤 3：实现 emitter**
  ```typescript
  // src/adapters/claude-code/emitter.ts

  import fs from 'node:fs';
  import path from 'node:path';
  import { validateDocument } from '../../../src/validator/index.js';
  import type { SessionState, NormalizedEvent } from './types.js';

  const REPLAY_SESSIONS_DIR = './replay-sessions';
  const SCHEMA_VERSION = '0.1.0';

  interface AgentReplayDocument {
    schema_version: string;
    session: SessionState;
    events: NormalizedEvent[];
    actions?: unknown[];
    decisions?: unknown[];
  }

  interface EmitResult {
    success: boolean;
    outputPath?: string;
    errors: string[];
  }

  function ensureSessionsDir(): void {
    if (!fs.existsSync(REPLAY_SESSIONS_DIR)) {
      fs.mkdirSync(REPLAY_SESSIONS_DIR, { recursive: true });
    }
  }

  function getDefaultOutputPath(sessionId: string): string {
    return path.join(REPLAY_SESSIONS_DIR, `${sessionId}.agent-replay.json`);
  }

  /**
   * 组装 agent-replay.json 文档
   */
  export function assembleDocument(
    session: SessionState,
    events: NormalizedEvent[]
  ): AgentReplayDocument {
    return {
      schema_version: SCHEMA_VERSION,
      session,
      events,
      actions: undefined, // v0.1 暂不实现
      decisions: undefined // v0.1 暂不实现
    };
  }

  /**
   * 生成并输出文档
   */
  export function emitDocument(
    session: SessionState,
    events: NormalizedEvent[],
    customOutputPath?: string
  ): EmitResult {
    const result: EmitResult = {
      success: false,
      errors: []
    };

    // 1. 组装文档
    const doc = assembleDocument(session, events);

    // 2. 校验文档
    const validationErrors = validateDocument(doc);
    if (validationErrors.length > 0) {
      result.errors = validationErrors.map(e => `${e.code}: ${e.message} (${e.path})`);
      console.error('[emitter] Document validation failed:');
      for (const err of result.errors) {
        console.error(`  - ${err}`);
      }
      return result;
    }

    // 3. 确定输出路径
    const outputPath = customOutputPath || getDefaultOutputPath(session.id);
    result.outputPath = outputPath;

    // 4. 确保目录存在
    ensureSessionsDir();

    // 5. 写入文件
    try {
      fs.writeFileSync(outputPath, JSON.stringify(doc, null, 2), 'utf8');
      result.success = true;
      console.log(`[emitter] Document written to: ${outputPath}`);
    } catch (error) {
      result.errors = [`Failed to write file: ${error}`];
      console.error(`[emitter] ${result.errors[0]}`);
    }

    return result;
  }
  ```

- [x] **步骤 4：运行测试确认通过**
  ```bash
  npm run test:claude-code -- test/emitter.test.ts
  ```
  预期：通过

- [x] **步骤 5：提交**
  ```bash
  git add src/adapters/claude-code/emitter.ts test/emitter.test.ts
  git commit -m "feat: implement document emitter with schema validation"
  ```

archived-with: 2026-06-25-claude-code-event-collector
---

### Task 8：Hook Entry（入口脚本）

**文件**：
- 创建：`src/adapters/claude-code/hook-entry.ts`
- 创建：`test/hook-entry.test.ts`
- 创建：`test/fixtures/hook-sequence/session-start.json`
- 创建：`test/fixtures/hook-sequence/pre-read.json`
- 创建：`test/fixtures/hook-sequence/post-read.json`
- 创建：`test/fixtures/hook-sequence/stop.json`

**接口**：
- 消费：所有其他模块
- 产出：可执行的 hook 入口脚本

- [x] **步骤 1：创建 hook fixtures**
  ```json
  // test/fixtures/hook-sequence/session-start.json
  {
    "phase": "session_start",
    "session_id": "test-session-123",
    "agent": "claude-code",
    "agent_version": "1.0.0",
    "model": "claude-3-opus-20240229",
    "timestamp": "2024-01-01T00:00:00.000Z",
    "transcript_path": "/tmp/transcript.json"
  }
  ```

  ```json
  // test/fixtures/hook-sequence/pre-read.json
  {
    "phase": "pre",
    "tool_name": "Read",
    "tool_input": {
      "file_path": "/test/package.json"
    },
    "session_id": "test-session-123",
    "timestamp": "2024-01-01T00:00:01.000Z"
  }
  ```

  ```json
  // test/fixtures/hook-sequence/post-read.json
  {
    "phase": "post",
    "tool_name": "Read",
    "exit_code": 0,
    "session_id": "test-session-123",
    "timestamp": "2024-01-01T00:00:02.000Z"
  }
  ```

  ```json
  // test/fixtures/hook-sequence/stop.json
  {
    "phase": "stop",
    "session_id": "test-session-123",
    "timestamp": "2024-01-01T00:10:00.000Z"
  }
  ```

- [x] **步骤 2：编写 hook-entry 测试**
  ```typescript
  import { describe, it, before, after } from 'node:test';
  import assert from 'node:assert';
  import { spawnSync } from 'node:child_process';
  import fs from 'node:fs';
  import path from 'node:path';
  import os from 'node:os';

  describe('hook-entry', () => {
    let tempDir: string;
    let originalCwd: string;
    const fixturesDir = path.join('test', 'fixtures', 'hook-sequence');

    before(() => {
      originalCwd = process.cwd();
      tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hook-entry-test-'));
      process.chdir(tempDir);
      
      // 创建测试用的空 transcript
      fs.writeFileSync('transcript.json', JSON.stringify({ messages: [] }), 'utf8');
    });

    after(() => {
      process.chdir(originalCwd);
      fs.rmSync(tempDir, { recursive: true, force: true });
    });

    function runHook(fixtureName: string): { stdout: string; stderr: string; status: number | null } {
      const fixturePath = path.join(originalCwd, fixturesDir, fixtureName);
      const hookEntryPath = path.join(originalCwd, 'src', 'adapters', 'claude-code', 'hook-entry.ts');
      
      const input = fs.readFileSync(fixturePath, 'utf8');
      const result = spawnSync('npx', ['tsx', hookEntryPath], {
        input,
        encoding: 'utf8'
      });
      
      return {
        stdout: result.stdout,
        stderr: result.stderr,
        status: result.status
      };
    }

    it('should handle session_start hook', () => {
      const result = runHook('session-start.json');
      assert.strictEqual(result.status, 0);
      
      // 检查状态文件已创建
      const eventsPath = path.join('replay-sessions', 'test-session-123.events.ndjson');
      const metaPath = path.join('replay-sessions', 'test-session-123.session.json');
      assert.ok(fs.existsSync(metaPath));
    });

    it('should handle pre and post hooks', () => {
      runHook('session-start.json');
      runHook('pre-read.json');
      const result = runHook('post-read.json');
      assert.strictEqual(result.status, 0);
    });

    it('should handle stop hook and emit document', () => {
      runHook('session-start.json');
      runHook('pre-read.json');
      runHook('post-read.json');
      const result = runHook('stop.json');
      assert.strictEqual(result.status, 0);
      
      // 检查最终文档已生成
      const docPath = path.join('replay-sessions', 'test-session-123.agent-replay.json');
      assert.ok(fs.existsSync(docPath));
      
      const content = fs.readFileSync(docPath, 'utf8');
      const doc = JSON.parse(content);
      assert.strictEqual(doc.schema_version, '0.1.0');
      assert.strictEqual(doc.events.length, 1);
    });

    it('should handle malformed input gracefully', () => {
      const hookEntryPath = path.join(originalCwd, 'src', 'adapters', 'claude-code', 'hook-entry.ts');
      const result = spawnSync('npx', ['tsx', hookEntryPath], {
        input: 'not valid json',
        encoding: 'utf8'
      });
      
      // 宽容 parser：应该警告但不崩溃（退出码可能非 0）
      assert.ok(result.stderr.includes('Failed to parse'));
    });
  });
  ```

- [x] **步骤 3：运行测试确认失败**
  ```bash
  npm run test:claude-code -- test/hook-entry.test.ts
  ```
  预期：失败

- [x] **步骤 4：实现 hook-entry**
  ```typescript
  // src/adapters/claude-code/hook-entry.ts

  import {
    appendEvent,
    readAllEvents,
    writeSessionMeta,
    readSessionMeta
  } from './state-store.js';
  import { parseTranscript } from './transcript-parser.js';
  import { normalizeEvents } from './normalizer.js';
  import { emitDocument } from './emitter.js';
  import type { RawEvent, SessionState } from './types.js';

  /**
   * 生成 UUID v4（回退用）
   */
  function generateUUID(): string {
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
      const r = Math.random() * 16 | 0;
      const v = c === 'x' ? r : (r & 0x3 | 0x8);
      return v.toString(16);
    });
  }

  /**
   * 从 stdin 读取 JSON
   */
  async function readStdin(): Promise<string> {
    return new Promise((resolve, reject) => {
      let buffer = '';
      process.stdin.on('data', (chunk) => {
        buffer += chunk;
      });
      process.stdin.on('end', () => {
        resolve(buffer);
      });
      process.stdin.on('error', reject);
    });
  }

  /**
   * 宽容解析：字段缺失时使用默认值并警告
   */
  function parseHookInput(input: string): RawEvent {
    try {
      const parsed = JSON.parse(input) as Partial<RawEvent>;
      
      // 确保必需字段有默认值
      const event: RawEvent = {
        phase: parsed.phase || 'stop',
        timestamp: parsed.timestamp || new Date().toISOString(),
        ...parsed
      };
      
      // 警告缺失字段
      if (!parsed.session_id) {
        console.warn('[hook-entry] Warning: session_id missing, will generate UUID');
      }
      if (!parsed.timestamp) {
        console.warn('[hook-entry] Warning: timestamp missing, using current time');
      }
      
      return event;
    } catch (error) {
      console.error('[hook-entry] Failed to parse hook input:', error);
      // 返回最小有效事件
      return {
        phase: 'stop',
        timestamp: new Date().toISOString()
      };
    }
  }

  /**
   * 处理 SessionStart hook
   */
  function handleSessionStart(event: RawEvent): void {
    const sessionId = event.session_id || generateUUID();
    
    const session: SessionState = {
      id: sessionId,
      agent: event.agent || 'claude-code',
      agent_version: event.agent_version || 'unknown',
      model: event.model || 'unknown',
      started_at: event.timestamp,
      transcript_path: event.transcript_path
    };
    
    writeSessionMeta(session);
    appendEvent(sessionId, { ...event, session_id: sessionId });
    
    console.log(`[hook-entry] Session started: ${sessionId}`);
  }

  /**
   * 处理 PreToolUse / PostToolUse hook
   */
  function handleToolEvent(event: RawEvent): void {
    const sessionId = event.session_id || generateUUID();
    appendEvent(sessionId, { ...event, session_id: sessionId });
    
    if (event.phase === 'pre') {
      console.log(`[hook-entry] Pre tool use: ${event.tool_name}`);
    } else {
      console.log(`[hook-entry] Post tool use: ${event.tool_name}, exit=${event.exit_code}`);
    }
  }

  /**
   * 处理 Stop hook（组装并输出文档）
   */
  function handleStop(event: RawEvent): void {
    const sessionId = event.session_id || generateUUID();
    
    // 1. 读取 session 元数据
    let session = readSessionMeta(sessionId);
    if (!session) {
      console.warn('[hook-entry] Warning: No session meta found, creating minimal');
      session = {
        id: sessionId,
        agent: 'claude-code',
        agent_version: 'unknown',
        model: 'unknown',
        started_at: event.timestamp
      };
    }
    
    // 2. 更新 ended_at
    session.ended_at = event.timestamp;
    
    // 3. 读取所有原始事件
    const rawEvents = readAllEvents(sessionId);
    
    // 4. 解析 transcript
    const transcriptResult = parseTranscript(session.transcript_path);
    if (transcriptResult.goal) {
      session.goal = transcriptResult.goal;
    }
    
    // 5. 归一化事件
    const normalizedEvents = normalizeEvents(rawEvents, transcriptResult.llm_calls);
    
    // 6. 输出文档
    const result = emitDocument(session, normalizedEvents);
    
    if (!result.success) {
      process.exit(1);
    }
  }

  /**
   * 主入口
   */
  async function main(): Promise<void> {
    const input = await readStdin();
    const event = parseHookInput(input);
    const sessionId = event.session_id || generateUUID();
    
    switch (event.phase) {
      case 'session_start':
        handleSessionStart(event);
        break;
        
      case 'pre':
      case 'post':
        handleToolEvent(event);
        break;
        
      case 'stop':
        handleStop(event);
        break;
        
      default:
        console.warn(`[hook-entry] Unknown phase: ${event.phase}`);
        // 也记录下来
        appendEvent(sessionId, event);
    }
  }

  main().catch((error) => {
    console.error('[hook-entry] Unhandled error:', error);
    process.exit(1);
  });
  ```

- [x] **步骤 5：运行测试确认通过**
  ```bash
  npm run test:claude-code -- test/hook-entry.test.ts
  ```
  预期：通过

- [x] **步骤 6：提交**
  ```bash
  git add src/adapters/claude-code/hook-entry.ts test/hook-entry.test.ts test/fixtures/hook-sequence/*.json
  git commit -m "feat: implement hook entry script"
  ```

archived-with: 2026-06-25-claude-code-event-collector
---

### Task 9：集成测试

**文件**：
- 创建：`test/integration.test.ts`

**接口**：
- 消费：所有模块
- 产出：端到端集成测试

- [x] **步骤 1：编写集成测试**
  ```typescript
  import { describe, it, before, after } from 'node:test';
  import assert from 'node:assert';
  import fs from 'node:fs';
  import path from 'node:path';
  import os from 'node:os';
  import {
    writeSessionMeta,
    appendEvent,
    readAllEvents,
    readSessionMeta
  } from '../src/adapters/claude-code/state-store.js';
  import { parseTranscript } from '../src/adapters/claude-code/transcript-parser.js';
  import { normalizeEvents } from '../src/adapters/claude-code/normalizer.js';
  import { emitDocument } from '../src/adapters/claude-code/emitter.js';
  import type { RawEvent, SessionState } from '../src/adapters/claude-code/types.js';

  describe('integration', () => {
    let tempDir: string;
    let originalCwd: string;

    before(() => {
      originalCwd = process.cwd();
      tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'integration-test-'));
      process.chdir(tempDir);
      
      // 创建测试 transcript
      const transcript = {
        messages: [
          {
            role: 'user',
            content: 'Build a simple calculator',
            timestamp: '2024-01-01T00:00:00.000Z'
          },
          {
            role: 'assistant',
            content: 'I will help you build a calculator...',
            timestamp: '2024-01-01T00:00:01.000Z',
            usage: { input_tokens: 20, output_tokens: 30 }
          }
        ]
      };
      fs.writeFileSync('transcript.json', JSON.stringify(transcript, null, 2), 'utf8');
    });

    after(() => {
      process.chdir(originalCwd);
      fs.rmSync(tempDir, { recursive: true, force: true });
    });

    it('should run full end-to-end workflow', () => {
      const sessionId = 'integration-test-session';
      
      // 1. SessionStart
      const session: SessionState = {
        id: sessionId,
        agent: 'claude-code',
        agent_version: '1.0.0',
        model: 'claude-3-opus',
        started_at: '2024-01-01T00:00:00.000Z',
        transcript_path: 'transcript.json'
      };
      writeSessionMeta(session);
      
      // 2. 模拟一系列工具调用
      const events: RawEvent[] = [
        {
          phase: 'pre',
          tool_name: 'Read',
          tool_input: { file_path: '/package.json' },
          timestamp: '2024-01-01T00:00:01.000Z',
          session_id: sessionId
        },
        {
          phase: 'post',
          tool_name: 'Read',
          exit_code: 0,
          timestamp: '2024-01-01T00:00:02.000Z',
          session_id: sessionId
        },
        {
          phase: 'pre',
          tool_name: 'Edit',
          tool_input: {
            file_path: '/index.js',
            old_string: '',
            new_string: 'console.log("Hello");'
          },
          timestamp: '2024-01-01T00:00:03.000Z',
          session_id: sessionId
        },
        {
          phase: 'post',
          tool_name: 'Edit',
          exit_code: 0,
          timestamp: '2024-01-01T00:00:04.000Z',
          session_id: sessionId
        },
        {
          phase: 'pre',
          tool_name: 'Bash',
          tool_input: { command: 'npm test' },
          timestamp: '2024-01-01T00:00:05.000Z',
          session_id: sessionId
        },
        {
          phase: 'post',
          tool_name: 'Bash',
          exit_code: 0,
          timestamp: '2024-01-01T00:00:10.000Z',
          session_id: sessionId
        },
        {
          phase: 'pre',
          tool_name: 'Glob',
          tool_input: { pattern: '*.js' },
          timestamp: '2024-01-01T00:00:11.000Z',
          session_id: sessionId
        }
        // post 缺失：应该标记为 cancelled
      ];
      
      for (const event of events) {
        appendEvent(sessionId, event);
      }
      
      // 3. Stop：读取、解析、归一化、输出
      const savedSession = readSessionMeta(sessionId)!;
      savedSession.ended_at = '2024-01-01T00:10:00.000Z';
      
      const rawEvents = readAllEvents(sessionId);
      const transcriptResult = parseTranscript(savedSession.transcript_path);
      if (transcriptResult.goal) {
        savedSession.goal = transcriptResult.goal;
      }
      
      const normalizedEvents = normalizeEvents(rawEvents, transcriptResult.llm_calls);
      const result = emitDocument(savedSession, normalizedEvents);
      
      // 4. 验证结果
      assert.strictEqual(result.success, true);
      assert.ok(result.outputPath);
      
      // 验证文档内容
      const docContent = fs.readFileSync(result.outputPath!, 'utf8');
      const doc = JSON.parse(docContent);
      
      assert.strictEqual(doc.schema_version, '0.1.0');
      assert.strictEqual(doc.session.goal, 'Build a simple calculator');
      assert.strictEqual(doc.events.length, 5); // 4 个工具 + 1 个 llm_call
      
      // 验证事件类型
      const eventTypes = doc.events.map((e: any) => e.type);
      assert.ok(eventTypes.includes('read_file'));
      assert.ok(eventTypes.includes('edit_file'));
      assert.ok(eventTypes.includes('run_test'));
      assert.ok(eventTypes.includes('search_code'));
      assert.ok(eventTypes.includes('llm_call'));
      
      // 验证 cancelled 事件
      const cancelledEvent = doc.events.find((e: any) => e.type === 'search_code');
      assert.strictEqual(cancelledEvent.outcome, 'cancelled');
    });
  });
  ```

- [x] **步骤 2：运行测试确认通过**
  ```bash
  npm run test:claude-code -- test/integration.test.ts
  ```
  预期：通过

- [x] **步骤 3：提交**
  ```bash
  git add test/integration.test.ts
  git commit -m "feat: add integration test"
  ```

archived-with: 2026-06-25-claude-code-event-collector
---

### Task 10：配置与文档

**文件**：
- 创建：`.claude/settings.json.example`
- 创建：`docs/claude-code-setup.md`
- 创建：`src/adapters/claude-code/index.ts`（导出公共 API）

**接口**：
- 消费：无
- 产出：配置示例与安装文档

- [x] **步骤 1：创建设置示例**
  ```json
  // .claude/settings.json.example
  {
    "hooks": {
      "session_start": "npx tsx src/adapters/claude-code/hook-entry.ts",
      "pre_tool_use": "npx tsx src/adapters/claude-code/hook-entry.ts",
      "post_tool_use": "npx tsx src/adapters/claude-code/hook-entry.ts",
      "stop": "npx tsx src/adapters/claude-code/hook-entry.ts"
    }
  }
  ```

- [x] **步骤 2：创建公共导出**
  ```typescript
  // src/adapters/claude-code/index.ts

  export * from './types.js';
  export * from './tool-mapping.js';
  export * from './state-store.js';
  export * from './transcript-parser.js';
  export * from './normalizer.js';
  export * from './emitter.js';
  // 不导出 hook-entry（它是可执行脚本）
  ```

- [x] **步骤 3：创建设置文档**
  ```markdown
  # Claude Code Adapter Setup

  本适配器从 Claude Code 会话中捕获事件并生成符合 `agent-replay.json` v0.1.0 规范的文档。

  ## 安装步骤

  1. **确保依赖已安装**
     ```bash
     npm install
     ```

  2. **配置 Claude Code hooks**
     - 复制示例配置：
       ```bash
       cp .claude/settings.json.example .claude/settings.json
       ```
     - 根据需要调整路径（如果你的项目结构不同）

  3. **测试配置**
     - 启动 Claude Code 会话
     - 使用一些工具（Read, Edit, Bash 等）
     - 结束会话后检查 `./replay-sessions/` 目录
     - 应该看到生成的 `<session-id>.agent-replay.json` 文件

  ## 输出文件

  - `./replay-sessions/<session-id>.events.ndjson`：原始事件日志（崩溃安全）
  - `./replay-sessions/<session-id>.session.json`：Session 元数据
  - `./replay-sessions/<session-id>.agent-replay.json`：最终输出文档（通过 schema 校验）

  ## 故障排除

  - 如果没有生成文件，检查：
    - `.claude/settings.json` 路径是否正确
    - `hook-entry.ts` 是否有执行权限
    - Claude Code 是否有权限写入 `./replay-sessions/`

  - 如果文档校验失败：
    - 检查 stderr 输出的错误信息
    - 确保 `agent-replay-data-standard` 的 schema 文件存在

  ## 开发

  运行测试：
  ```bash
  npm run test:claude-code
  ```

  构建（可选，TypeScript 可以直接用 tsx 运行）：
  ```bash
  npm run build:claude-code
  ```
  ```

- [x] **步骤 4：运行所有测试确认**
  ```bash
  npm run test:claude-code
  ```
  预期：全部通过

- [x] **步骤 5：提交**
  ```bash
  git add .claude/settings.json.example docs/claude-code-setup.md src/adapters/claude-code/index.ts
  git commit -m "feat: add configuration and setup documentation"
  ```

archived-with: 2026-06-25-claude-code-event-collector
---

### Task 11：最终验证与提交

**文件**：无（验证所有内容）

- [x] **步骤 1：运行所有测试**
  ```bash
  npm run test:claude-code
  ```
  预期：全部通过

- [x] **步骤 2：运行 OpenSpec 验证**
  ```bash
  openspec validate claude-code-event-collector
  ```
  预期：通过

- [x] **步骤 3：最终提交**
  ```bash
  git add -u
  git commit -m "feat(claude-code-adapter): complete implementation - collect events and emit agent-replay.json"
  ```

archived-with: 2026-06-25-claude-code-event-collector
---

## 计划完成

计划已保存到：`docs/superpowers/plans/2026-06-25-claude-code-event-collector.md`

### 执行选项

1. **Subagent-Driven（推荐）**：我为每个任务分派独立的 subagent，任务间有检查点
2. **Inline Execution**：在当前会话中使用 `executing-plans` 技能批量执行

你想选择哪种方式？
