---
comet_change: replay-viewer-web
role: technical-design
canonical_spec: openspec
---

# Technical Design: replay-viewer-web

## 1. Context

- **上游**：#1 `agent-replay-data-standard`（归档）定义数据契约；#2 `claude-code-event-collector`（归档）产出 `./replay-sessions/<sessionId>.agent-replay.json`；#3 `replay-storage-sqlite`（归档）提供 SQLite 查询 API（`listSessions` / `getSessionEvents` / `queryEventsByTimeRange` / `queryEventsByType` / `queryEventsByOutcome` / `getEventSubtree` / `getSessionTokenSummary`）。
- **本 change**：构建 Web Replay Viewer，从 SQLite 读取会话数据，渲染可交互三栏 UI + 回放引擎，是 PRD v0.1 的用户可见交付。
- **下游**：#5 分析功能（Decision Tree、Failure Analysis）在本 UI 基础上扩展中间视图。
- **PRD 定位**：MVP 终点（v0.1）。UI 效果参考 Chrome DevTools（三栏）、GitHub Commit History（时间线）、Jaeger Trace（调用链）。

## 2. Goals / Non-Goals

**Goals**
- 实现回放引擎：加载会话、时间线导航（播放/暂停/快进/跳转/速度调节）
- 实现三栏 UI（Timeline / Action Flow | Token Statistics / Detail Panel）
- 实现核心事件类型的可读渲染（8 种核心类型 + ext:* 通用）
- 实现 Token 统计面板
- 实现嵌套树折叠展示
- 实现虚拟滚动应对大量事件
- 实现 HTTP 后端封装 #3 查询 API

**Non-Goals**
- Decision Tree 可视化（#5）
- Failure Analysis（#5）
- 多 Agent 对比（v0.3+）
- 多用户/权限/团队功能（企业版）
- 实时流式回放（v0.1 加载完整会话后回放）
- 移动端适配（v0.1 桌面优先）
- Token 柱状图（stretch goal，留 #5）

## 3. Decisions

### 3.1 OpenSpec 已确认决策（7 项）

| # | 决策 | 选择 | 理由 |
|---|------|------|------|
| 1 | 前端框架 | React 18 + Vite + TypeScript | 生态成熟，react-window/react-diff-viewer 开箱即用，Vite 开发体验快 |
| 2 | 后端 | Express 薄后端，REST 端点与 #3 函数一一对应 | 最简，GraphQL 过度设计，后端仅转发查询 |
| 3 | 回放引擎 | 基于事件索引，按速度推进 | 事件离散，真实时钟间隔不规律体验差 |
| 4 | 布局 | 三栏固定，中间可切换 Action Flow / Token Statistics | Token Analysis 重要，切换比单独页签贴合"回放"语境 |
| 5 | 嵌套树 | Timeline 缩进 + 默认折叠 + "+N nested events" | 平铺淹没主线，缩进+折叠按需深入 |
| 6 | 虚拟滚动 | react-window | 轻量、维护活跃、API 简单 |
| 7 | diff 渲染 | react-diff-viewer-continued | 开箱即用高亮增删行 |

### 3.2 Brainstorming 补充决策（6 项）

| # | 决策 | 选择 | 理由 |
|---|------|------|------|
| 8 | 代码组织 | 单仓库双项目（backend/ + frontend/） | 共享 #3 代码，前后端独立 tsconfig，部署简单 |
| 9 | 状态管理 | React Context + useReducer | v0.1 复杂度低，无需 Zustand；engine 通过 useSyncExternalStore 桥接 |
| 10 | Play 推进 | setInterval 驱动 | 简单渐进，高速 timer 精度足够事件回放 |
| 11 | 会话入口 | SessionListPage + /sessions/:id | URL 可深链，SPA fallback 已暗示多路由 |
| 12 | 前端测试 | Vitest + RTL + MSW + jsdom | 不引入 Playwright 重依赖 |
| 13 | 后端测试 | Vitest + supertest + 临时 DB | 与 #3 测试策略一致，覆盖真实集成 |

## 4. Module Structure

```
src/viewer/
├── backend/                      # Express + TypeScript (Node ESM)
│   ├── tsconfig.json             # moduleResolution Bundler, noEmit false
│   ├── server.ts                 # 启动入口：openDatabase + app.listen
│   ├── routes.ts                 # API 路由定义
│   ├── storage.ts                # 初始化 #3，导出查询函数
│   ├── errors.ts                 # 错误中间件
│   └── static.ts                 # 静态文件 + SPA fallback
├── frontend/                     # Vite + React 18 + TypeScript
│   ├── tsconfig.json
│   ├── vite.config.ts            # dev 代理 /api → localhost:3000
│   ├── index.html
│   └── src/
│       ├── main.tsx
│       ├── App.tsx               # react-router-dom 6 路由
│       ├── pages/
│       │   ├── SessionListPage.tsx
│       │   └── ViewerPage.tsx
│       ├── components/
│       │   ├── Timeline.tsx
│       │   ├── ActionFlow.tsx
│       │   ├── TokenStatistics.tsx
│       │   ├── DetailPanel.tsx
│       │   ├── PlaybackBar.tsx
│       │   └── EventRow.tsx
│       ├── engine/
│       │   └── ReplayEngine.ts   # EventEmitter class
│       ├── state/
│       │   └── ViewerContext.tsx # Context + useReducer
│       ├── renderers/
│       │   ├── icons.ts
│       │   └── summaries.ts
│       └── api/
│           └── client.ts         # fetch wrapper
└── shared/
    └── types.ts                  # 从 #3 re-export NormalizedEvent 等
```

**依赖**：
- 运行时：react 18、react-dom、react-router-dom 6、react-window、react-diff-viewer-continued、react-resizable-panels、express、cors
- 开发：vite、@vitejs/plugin-react、vitest、@testing-library/react、msw、supertest、tsx、@types/*

**与 #3 集成**：backend `import { listSessions, getSessionEvents, ... } from '../../storage/sqlite/index.js'`；启动时 `openDatabase(process.env.REPLAY_DB_PATH || './replay-db/replay.db')`。

## 5. Data Flow

```
用户访问 /  ──▶  SessionListPage
                     │ fetch('/api/sessions')
                     ▼
                Backend listSessions()  ──▶  #3 SQLite
                     │
                     ▼
用户点击 session  ──▶  /sessions/:id  ──▶  ViewerPage 挂载
                                          │
                  ┌───────────────────────┴───────────────────────┐
                  │ ReplayEngine.load(sessionId)                   │
                  │   ├─ fetch /api/sessions/:id/events            │
                  │   └─ fetch /api/sessions/:id/tokens            │
                  │ 构建 events[] + eventById Map                  │
                  │ emit 'loaded'                                  │
                  └───────────────────────┬───────────────────────┘
                                          ▼
                  ViewerContext dispatch LOAD_SESSION
                                          │
          ┌───────────────┬───────────────┴───────────────┬───────────────┐
          ▼               ▼                               ▼               ▼
      Timeline      Action Flow /                  DetailPanel      PlaybackBar
      (react-window) Token Statistics              (envelope+       (Play/Pause/
                    (中间视图切换)                  payload+tokens    Step/Speed/
                                                      +diff)          Progress)
          │                                               │               │
          └───── 点击行 / 拖动进度条 ──────────────────────┴───────────────┘
                                  ▼
                  ReplayEngine.seekToIndex/seekToEventId
                                  │
                                  ▼ emit 'position-changed'
                  ViewerContext dispatch POSITION_CHANGED
                                  │
                                  ▼ 所有订阅 Context 的组件 re-render
```

## 6. Key Implementation Details

### 6.1 后端（backend/）

**端点**（与 spec 一一对应）：

| 路由 | #3 函数 | 查询参数 |
|------|---------|----------|
| `GET /api/sessions` | listSessions() | — |
| `GET /api/sessions/:id/events` | getSessionEvents / queryEventsByTimeRange / ByType / ByOutcome | `?from&to`、`?type=` (CSV)、`?outcome=` (CSV) |
| `GET /api/sessions/:id/tokens` | getSessionTokenSummary | — |
| `GET /api/sessions/:id/events/subtree/:eventId` | getEventSubtree | — |

**过滤组合**：`/events` 端点按查询参数组合：
- 仅 `from/to` → queryEventsByTimeRange
- 仅 `type` → queryEventsByType
- 仅 `outcome` → queryEventsByOutcome
- 多个同时 → 分别调用取交集（JS 层 filter；v0.1 事件 ≤ 数千可接受）
- 无参数 → getSessionEvents

**Session 存在性检查**：`getSessionEvents` 返回 `[]` 不区分"不存在"与"空"。用 `listSessions()` 检查 session 是否存在，不存在返回 404 `{ error: "session not found" }`。

**错误处理**：
- 400：`from/to` 不是合法 ISO 时间戳 → `{ error: "invalid 'from' parameter", details: { value: "..." } }`
- 404：session 不存在 → `{ error: "session not found" }`
- 500：catch 未处理错误 → `{ error: "internal server error" }`，日志记 stack 不暴露
- #3 `DatabaseNotOpenError` → 500（启动配置问题，但启动时已强制 open 应不发生）

**静态文件**：`express.static(frontendDist)` serve `src/viewer/frontend/dist`；SPA fallback `app.get('*', sendFile(indexHtml))`，但 `/api/*` 路由优先匹配。

**启动**（server.ts）：
```typescript
const dbPath = process.env.REPLAY_DB_PATH || './replay-db/replay.db';
const port = parseInt(process.env.REPLAY_VIEWER_PORT || '3000', 10);
openDatabase(dbPath);  // 失败直接抛出，进程退出
const app = createApp();
app.listen(port, () => console.log(`Replay viewer on http://localhost:${port}`));
```

### 6.2 Replay Engine（frontend/src/engine/ReplayEngine.ts）

```typescript
type EngineState = 'idle' | 'loading' | 'ready' | 'playing' | 'paused' | 'completed' | 'error';
type Speed = 0.5 | 1 | 2 | 5;

class ReplayEngine extends EventEmitter {
  private events: NormalizedEvent[] = [];
  private eventById: Map<string, NormalizedEvent> = new Map();
  private currentIndex: number = -1;
  private state: EngineState = 'idle';
  private speed: Speed = 1;
  private timer: ReturnType<typeof setInterval> | null = null;
  private readonly BASE_INTERVAL_MS = 1000;

  async load(sessionId: string): Promise<void>;
  play(): void;
  pause(): void;
  seekToIndex(index: number): void;
  seekToEventId(eventId: string): void;
  stepForward(): void;
  stepBackward(): void;
  setSpeed(speed: Speed): void;
  getPosition(): { index: number; event: NormalizedEvent | null };
  getState(): EngineState;
  on(event: 'loaded' | 'position-changed' | 'completed' | 'error', cb: (...args: any[]) => void): this;
}
```

**Play 机制**（setInterval）：
- `play()`：`state = 'playing'`；启动 `timer = setInterval(() => this.advance(), BASE_INTERVAL_MS / speed)`
- `advance()`：`currentIndex++`；若 `>= events.length` → emit `completed`、`state = 'completed'`、`clearInterval`、`currentIndex = events.length - 1`；否则 emit `position-changed` with `{ index, event }`
- `pause()`：`clearInterval(timer)`、`timer = null`、`state = 'paused'`
- `setSpeed(s)`：更新 `speed`；若 `state === 'playing'`，`clearInterval` + 重启 timer 用新间隔
- `seekToIndex(i)`：clamp 到 `[0, length-1]`，更新 `currentIndex`，emit `position-changed`；若 playing 不停 timer
- `stepForward/stepBackward`：`currentIndex +/- 1`，emit `position-changed`，不改变 playing 状态（若 playing 暂停）

**速度档位**：0.5x = 2000ms、1x = 1000ms、2x = 500ms、5x = 200ms。

**加载流程**：`load(sessionId)` → `state = 'loading'` → `Promise.all([fetch('/api/sessions/:id/events'), fetch('/api/sessions/:id/tokens')])` → 构建数组与 map → `currentIndex = 0` → `state = 'ready'` → emit `loaded`。fetch 失败或 404 → `state = 'error'` → emit `error` with message。

**与 React 集成**：`useReplayEngine(sessionId)` hook 在 ViewerPage 挂载时创建单例 engine，`useSyncExternalStore` subscribe engine 状态变化（engine 维护 `listeners: Set<() => void>`），dispatch 到 Context。

### 6.3 前端 UI（frontend/src/）

**路由**（react-router-dom 6）：
- `/` → SessionListPage：`fetch('/api/sessions')` 渲染表格（id、agent、model、started_at、event_count），点击行 → `navigate('/sessions/:id')`
- `/sessions/:id` → ViewerPage：挂载 ReplayEngine，渲染三栏 + PlaybackBar

**状态管理**（React Context + useReducer）：
- `ViewerContext` 持有：`engine`、`session`、`events`、`actions`、`decisions`、`tokenSummary`、`currentIndex`、`state`、`speed`、`middleView` ('action-flow' | 'token-stats')、`selectedEventId`、`expandedSubtrees: Set<string>`
- Actions：`LOAD_SESSION`、`POSITION_CHANGED`、`STATE_CHANGED`、`SET_SPEED`、`SET_MIDDLE_VIEW`、`SELECT_EVENT`、`TOGGLE_SUBTREE`

**三栏布局**：
- `react-resizable-panels` 提供拖拽分隔条，默认 25%/50%/25%
- `react-window` `FixedSizeList` 做 Timeline 和 Action Flow 虚拟滚动

**Timeline**：
- 每行：`+12.3s`（相对 session.started_at）+ 类型图标 + 单行摘要
- 嵌套事件：`paddingLeft = depth * 16`；子树默认折叠，显示 `+N nested events`
- 折叠状态：`expandedSubtrees: Set<eventId>` 记在 Context
- 虚拟滚动：内部维护"展开后扁平行列表"（递归遍历 events，跳过折叠子树），react-window 只关心扁平列表

**Action Flow**：action 卡片列表（type、event_count、time_span），点击 → `engine.seekToEventId(firstEventId)`。空 actions 显示 placeholder。

**Token Statistics**：5 个总量 + USD 格式化（`Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })`）。无 llm_call 时显示 "No LLM calls in this session"。

**Detail Panel**：
- envelope 字段（event_id、type、timestamp、outcome、parent_event_id、action_id、decision_id）
- payload JSON（`<pre>` 格式化）
- tokens（input/output/cache_read/cache_write/cost）
- edit_file 事件用 `react-diff-viewer-continued` 渲染 split diff
- diff > 1000 行截断，显示 "Diff too large, showing first 1000 lines"
- 嵌套事件显示 "Jump to parent (evt_0001)" 链接

**PlaybackBar**：Play/Pause toggle、Step backward/forward、Speed selector（0.5x/1x/2x/5x）、`42 / 500` 指示、进度条点击 seek（`index = Math.round(ratio * total)`）

### 6.4 事件渲染器（renderers/）

**图标映射**（icons.ts）：
- read_file → 📄、edit_file → ✏️、search_code → 🔍、run_test → 🧪、open_browser → 🌐、call_api → 🔌、llm_call → 🤖、decision → 🎯
- ext:* → ⚡（通用扩展图标）

**单行摘要**（summaries.ts）：
- read_file → `Read <path>`
- edit_file → `Edit <path>`
- search_code → `Search "<query>"`
- run_test → `Run <command>`
- open_browser → `Open <url>`
- call_api → `API <endpoint>`
- llm_call → `LLM call (<input>/<output> tokens)`
- decision → `Decision: <chosen>`
- ext:* → `<type>`

## 7. Test Strategy

### 7.1 后端测试（Vitest + supertest + 临时 DB）

每例 `beforeEach`：临时文件 DB → `openDatabase(tmpPath)` → `importDocument(fixture)`；`afterEach`：`closeDatabase()` + 删临时文件。

| # | 测试 | 验证 |
|---|------|------|
| 6.1 | 各端点正常返回 | /api/sessions、/events、/tokens、/subtree 返回正确 JSON |
| 6.2 | 过滤参数 | from/to、type CSV、outcome CSV、组合取交集 |
| 6.3 | SPA fallback | GET /sessions/s1 返回 index.html（测试时用临时 dist 目录） |
| 错误 | 404/400/500 | 不存在 session 404、非法 from 400、内部错误 500 无 stack |

### 7.2 Replay Engine 测试（Vitest + fake timers + MSW）

| # | 测试 | 验证 |
|---|------|------|
| 6.4 | Session loading | load 成功 emit loaded；404 emit error |
| | Play/Pause | play 后 setInterval 启动；pause 后停止；position-changed emit |
| | Seek | seekToIndex/seekToEventId 跳转正确 |
| | Step | stepForward/stepBackward 单步推进 |
| | Speed | setSpeed 重启 timer 用新间隔 |
| | Completed | 推进到最后 emit completed，state=completed |

用 `vi.useFakeTimers()` 控制 setInterval；MSW mock `/api/sessions/:id/events` 和 `/tokens`。

### 7.3 前端组件测试（Vitest + RTL + jsdom + MSW）

| # | 测试 | 验证 |
|---|------|------|
| 6.5 | Timeline 行渲染 | 每种核心类型一例（read_file/edit_file/llm_call/...） |
| 6.6 | 嵌套折叠/展开 | 渲染有子树的 session，点击 "+N nested events" 展开 |
| 6.7 | Detail Panel diff | edit_file 事件渲染 react-diff-viewer |
| | PlaybackBar | 反映 engine 状态（mock engine） |
| | Jump to parent | 嵌套事件点击链接 seek |

### 7.4 端到端测试（Vitest + jsdom）

6.8 用 #3 fixture（`test/fixtures/storage/valid-document.json`，10 events，5 llm_call）作为数据源：
- MSW mock 全部 API → 加载 session → Play → 验证 position-changed → Seek → 验证 Detail Panel 切换 → Token Statistics 正确
- 不用 Playwright（jsdom + MSW 足够 v0.1）

### 7.5 Fixture 策略

复用 #3 的 `test/fixtures/storage/valid-document.json`（已含 10 events、5 llm_call、嵌套树）；后端测试直接 `importDocument` 导入它。前端测试用 MSW 返回相同文档的 JSON。

## 8. Risks & Mitigations

| 风险 | 缓解 |
|------|------|
| 前端构建链复杂度高（Vite + React + TS + 测试） | 每个工具单独引入，脚手架任务先跑通最小 Vite + React 空壳 |
| react-window 与嵌套树折叠冲突 | Timeline 内部维护"展开后扁平行列表"，折叠/展开时重算；react-window 只关心扁平列表 |
| 后端过滤组合需 JS 层交集 | v0.1 事件 ≤ 数千，内存 filter 可接受；分别调 3 个查询函数取交集 |
| #3 DatabaseNotOpenError 在请求时抛 | backend 启动时强制 openDatabase，失败直接退出进程 |
| edit_file 大 diff 卡顿 | v0.1 不做 diff 虚拟化；diff > 1000 行截断显示 |
| 前后端 tsconfig 冲突 | 各自独立 tsconfig，shared/types.ts 只导出 type |
| setInterval 高速档位 timer 精度 | 事件回放不要求精确，5x=200ms 足够 |
| React 18 StrictMode 双调用影响 engine | engine 单例放在 useRef，不随 re-render 重建 |

## 9. OpenSpec Delta Spec 关系

本设计完全在 delta spec 范围内，不修改 OpenSpec 已定义的 3 个 capability（replay-engine / replay-viewer-ui / replay-viewer-backend）。6 项 brainstorming 决策是对 delta spec 的实现层补充，不构成 spec patch。
