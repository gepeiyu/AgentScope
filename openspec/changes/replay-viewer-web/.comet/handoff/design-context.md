# Comet Design Handoff

- Change: replay-viewer-web
- Phase: design
- Mode: compact
- Context hash: 05641bfc1ad019234d8f62dec91c1f679788b10aa5ebb53abeb0cbfb094f18d8

Generated-by: comet-handoff.sh

OpenSpec remains the canonical capability spec. This handoff is a deterministic, source-traceable context pack, not an agent-authored summary.

## openspec/changes/replay-viewer-web/proposal.md

- Source: openspec/changes/replay-viewer-web/proposal.md
- Lines: 1-33
- SHA256: e4d36a88adec943875fa72833ce7664322ca4cf6a5e4085c4b20f19082b99110

```md
## Why

#1–#3 建立了数据契约、采集器、存储，但数据仍是不可见的。PRD v0.1 的核心交付是 "Web Replay Viewer"——让开发者像查看 Git 历史一样查看 Agent 工作过程。没有 UI，"Agent 可观测"只是承诺，不是体验。本 change 实现 Web 回放查看器，从 SQLite 读取会话数据，渲染可交互的时间线，是 MVP 的用户可见层。

## What Changes

- 新增 Replay Engine：从 #3 查询 API 加载会话数据，提供回放控制（播放、暂停、快进、跳转、速度调节）
- 新增三栏 Web UI：左侧 Timeline（事件时间线）、中间 Action Flow（动作流）、右侧 Detail Panel（事件详情）
- 新增事件渲染器：每种核心事件类型的可读表示（read_file 显示路径、edit_file 显示 diff、llm_call 显示 token 等）
- 新增 Token 统计面板：按 #3 的 getSessionTokenSummary 展示 input/output/cache/cost
- 新增嵌套树折叠展示：parent_event_id 形成的子树默认折叠，可展开
- 新增虚拟滚动：大量事件（>1000）时的性能保障
- 新增后端 API 层：薄 HTTP 服务封装 #3 的查询 API，供前端调用

## Capabilities

### New Capabilities

- `replay-engine`: 回放引擎，加载会话数据并提供时间线导航控制（播放/暂停/快进/跳转/速度）
- `replay-viewer-ui`: 三栏 Web UI（Timeline / Action Flow / Detail Panel）与事件渲染
- `replay-viewer-backend`: 封装 #3 查询 API 的 HTTP 服务层

### Modified Capabilities

（无——本 change 消费 #3 的查询 API，不修改其 spec）

## Impact

- **新增代码**：`src/viewer/backend/`（HTTP 服务）、`src/viewer/frontend/`（Web UI）、`src/viewer/engine/`（回放引擎）
- **依赖**：前端 React + Vite；后端 Express（或原生 http）；依赖 #3 的查询 API
- **构建**：前端需打包构建，后端提供静态文件服务
- **后续 change 契约**：本 change 是 MVP 终点（v0.1）；#5 分析功能（Decision Tree、Failure Analysis）在本 UI 基础上扩展
- **风险**：前端技术栈选择；大量事件性能；嵌套树展示复杂度；diff 渲染
```

## openspec/changes/replay-viewer-web/design.md

- Source: openspec/changes/replay-viewer-web/design.md
- Lines: 1-97
- SHA256: 23cab7d7f6b7ef8882be16415839f0419f997d57c7e9dcbcf1a3b5cd46595d34

[TRUNCATED]

```md
## Context

#1–#3 已建立数据契约、采集器、SQLite 存储。本 change 实现 Web Replay Viewer，PRD v0.1 的用户可见交付。UI 效果参考 Chrome DevTools（三栏）、GitHub Commit History（时间线）、Jaeger Trace（调用链）。

当前状态：#3 的查询 API 是本 change 的数据源。实现顺序：#3 → #4。#3 完成前可用 mock 数据开发前端。

## Goals / Non-Goals

**Goals:**
- 实现回放引擎：加载会话、时间线导航（播放/暂停/快进/跳转/速度调节）
- 实现三栏 UI（Timeline / Action Flow / Detail Panel）
- 实现核心事件类型的可读渲染
- 实现 Token 统计面板
- 实现嵌套树折叠展示
- 实现虚拟滚动应对大量事件
- 实现 HTTP 后端封装 #3 查询 API

**Non-Goals:**
- Decision Tree 可视化（#5）
- Failure Analysis（#5）
- 多 Agent 对比（v0.3+）
- 多用户/权限/团队功能（企业版）
- 实时流式回放（v0.1 加载完整会话后回放）
- 移动端适配（v0.1 桌面优先）

## Decisions

### Decision 1: React + Vite + TypeScript

**选择**：前端用 React 18 + Vite + TypeScript。

**理由**：React 生态成熟，三栏布局与列表虚拟滚动（react-window）开箱即用；Vite 开发体验快；TS 与 #3 的查询 API 类型共享。Vue/Svelte 也可行，但 React 生态组件库最丰富。

**备选**：Vue 3（放弃，生态略逊）；Svelte（放弃，虚拟滚动等生态弱）。

### Decision 2: 薄 HTTP 后端用 Express

**选择**：后端用 Express 封装 #3 查询 API，提供 REST 端点：`GET /api/sessions`、`GET /api/sessions/:id/events`、`GET /api/sessions/:id/tokens` 等。同时 serve 前端静态文件。

**理由**：Express 最简，REST 端点与 #3 函数一一对应。GraphQL 过度设计。后端不做业务逻辑，仅转发查询。

**备选**：GraphQL（放弃，v0.1 查询场景简单）；原生 http（放弃，路由手动写麻烦）。

### Decision 3: 回放引擎基于事件索引而非真实时钟

**选择**：回放引擎用"当前事件索引"作为播放位置，按事件 timestamp 计算停留时长（可加速）。播放 = 按速度推进索引；快进 = 跳跃 N 个事件；跳转 = 直达指定事件。

**理由**：事件是离散的，"真实时钟回放"无意义（agent 思考间隔不规律）。索引式回放简单可控，用户能看清每个事件。速度调节 = 缩短每个事件的停留时间。

**备选**：真实时钟映射（放弃，间隔不规律体验差）。

### Decision 4: 三栏布局固定，中间 Action Flow 可切换为 Decision/Token 视图

**选择**：左 Timeline（固定）+ 中间主视图（可切换 Action Flow / Token 统计）+ 右 Detail Panel（固定）。Action Flow 是默认中间视图。

**理由**：PRD 明确三栏，但 Token Analysis 是重要功能，放中间视图切换比单独页签更贴合"回放"语境。Decision Tree 留给 #5 作为中间视图第三个选项。

### Decision 5: 嵌套树在 Timeline 用缩进 + 折叠

**选择**：Timeline 中嵌套事件用缩进表达层级，子树默认折叠（显示 "+N events"），点击展开。

**理由**：平铺会淹没主线；缩进 + 折叠让用户按需深入。折叠状态记忆在会话级别。

**备选**：单独的树视图（放弃，三栏已满）。

### Decision 6: 虚拟滚动用 react-window

**选择**：Timeline 与 Action Flow 列表用 react-window 虚拟滚动。

**理由**：单会话事件可达数千，全量渲染卡顿。react-window 轻量、维护活跃、API 简单。

**备选**：react-virtualized（放弃，体积大、API 复杂）；自研（放弃，没必要）。

### Decision 7: diff 渲染用 react-diff-viewer

**选择**：edit_file 事件的 diff 用 react-diff-viewer 渲染（高亮增删行）。

**理由**：diff 可读性核心在于高亮，手写成本高。react-diff-viewer 开箱即用、支持 unified/split。

## Risks / Trade-offs
```

Full source: openspec/changes/replay-viewer-web/design.md

## openspec/changes/replay-viewer-web/tasks.md

- Source: openspec/changes/replay-viewer-web/tasks.md
- Lines: 1-65
- SHA256: 26699236bf10b45f35e63cf7a8f64d798b03ca2a169ce072d0283b6cf0d7853a

```md
## 1. 项目脚手架

- [ ] 1.1 创建 `src/viewer/backend/` 与 `src/viewer/frontend/` 目录结构
- [ ] 1.2 前端脚手架：Vite + React 18 + TypeScript，配置 `src/viewer/frontend/`
- [ ] 1.3 后端脚手架：Express + TypeScript，配置 `src/viewer/backend/`
- [ ] 1.4 添加依赖：react、react-dom、react-window、react-diff-viewer、express、@types/*
- [ ] 1.5 配置开发脚本：`npm run viewer:dev`（并行前后端）、`npm run viewer:build`

## 2. Backend 实现

- [ ] 2.1 实现 storage 连接：读取 `REPLAY_DB_PATH`，初始化 #3 的查询 API 模块
- [ ] 2.2 实现 `GET /api/sessions` → listSessions()
- [ ] 2.3 实现 `GET /api/sessions/:id/events`（含 ?from/&to、?type=、?outcome= 过滤）
- [ ] 2.4 实现 `GET /api/sessions/:id/tokens` → getSessionTokenSummary()
- [ ] 2.5 实现 `GET /api/sessions/:id/events/subtree/:eventId` → getEventSubtree()
- [ ] 2.6 实现静态文件服务 + SPA fallback 到 index.html
- [ ] 2.7 实现错误处理：404/400/500 + JSON 错误体（无 stack trace）

## 3. Replay Engine 实现

- [ ] 3.1 实现 session 加载：调用后端 API 获取 events/actions/decisions/tokens，构建内存索引
- [ ] 3.2 实现事件按 id map + 时间戳有序数组
- [ ] 3.3 实现 Play/Pause：按速度推进事件索引
- [ ] 3.4 实现 Seek：按索引或 event id 跳转
- [ ] 3.5 实现 Step forward/backward：单步推进/回退
- [ ] 3.6 实现速度调节（0.5x/1x/2x/5x）
- [ ] 3.7 实现订阅机制：loaded/position-changed/completed/error 事件通知
- [ ] 3.8 实现播放完成处理：停在最后一个事件，发 completed 事件

## 4. Frontend 三栏 UI

- [ ] 4.1 实现三栏布局 + 可拖拽分隔条（默认 25%/50%/25%）
- [ ] 4.2 实现 Timeline 组件：react-window 虚拟滚动列表
- [ ] 4.3 实现 Timeline 行渲染：时间戳 + 类型图标 + 单行摘要（按核心类型派生）
- [ ] 4.4 实现嵌套树缩进 + 默认折叠 + "+N nested events" 提示 + 点击展开
- [ ] 4.5 实现 Action Flow 中间视图：action 卡片列表（类型、事件数、时间跨度）
- [ ] 4.6 实现 Action Flow 卡片点击 → seek 到首个事件
- [ ] 4.7 实现 Token Statistics 中间视图：5 个总量 + USD 格式化
- [ ] 4.8 实现中间视图切换（Action Flow / Token Statistics）
- [ ] 4.9 实现 Detail Panel：envelope 字段 + payload JSON + tokens
- [ ] 4.10 实现 edit_file 的 diff 渲染（react-diff-viewer，绿增红删）
- [ ] 4.11 实现嵌套事件的 "Jump to parent" 链接
- [ ] 4.12 实现播放控制条：Play/Pause、Step、Speed、位置指示、进度条点击 seek

## 5. 事件渲染器

- [ ] 5.1 实现核心类型图标映射（read_file/edit_file/search_code/run_test/open_browser/call_api/llm_call/decision）
- [ ] 5.2 实现核心类型单行摘要派生（read_file→"Read <path>"、edit_file→"Edit <path>"、llm_call→"LLM call (<input>/<output> tokens)" 等）
- [ ] 5.3 实现扩展类型图标与摘要（ext:* 用通用图标，摘要显示 type 名）

## 6. 测试

- [ ] 6.1 后端单元测试：各端点正常返回 + 错误状态码（404/400/500）
- [ ] 6.2 后端单元测试：查询参数过滤（from/to、type、outcome）
- [ ] 6.3 后端单元测试：SPA fallback（非 API 路由返回 index.html）
- [ ] 6.4 Engine 单元测试：加载、Play/Pause、Seek、Step、速度、completed
- [ ] 6.5 前端组件测试：Timeline 行渲染（每种核心类型）
- [ ] 6.6 前端组件测试：嵌套折叠/展开
- [ ] 6.7 前端组件测试：Detail Panel diff 渲染
- [ ] 6.8 端到端测试：用 #3 存储的真实会话，完整回放，三栏联动，token 统计正确

## 7. 收尾

- [ ] 7.1 运行 `openspec validate replay-viewer-web` 通过
- [ ] 7.2 git commit：`feat(viewer): web replay viewer with three-pane UI and playback engine`
```

## openspec/changes/replay-viewer-web/specs/replay-engine/spec.md

- Source: openspec/changes/replay-viewer-web/specs/replay-engine/spec.md
- Lines: 1-61
- SHA256: d392bc97fc610161883277bbcde734f35ac130e561be763e1b109639ebe153f0

```md
## ADDED Requirements

### Requirement: Session loading

The replay engine SHALL load a session by id via the backend API, fetching all events, actions, decisions, and token summary. The engine SHALL build an in-memory index of events by id and a chronological event array for playback.

#### Scenario: Session loaded successfully
- **WHEN** the engine loads session "s1"
- **THEN** the engine SHALL fetch events, actions, decisions, and token summary from the backend
- **AND** SHALL build an event-by-id map and a timestamp-ordered event array
- **AND** SHALL emit a "loaded" event to subscribers

#### Scenario: Session not found
- **WHEN** the engine loads a non-existent session id
- **THEN** the engine SHALL emit an "error" event with a not-found message
- **AND** SHALL NOT enter playback state

### Requirement: Playback controls

The engine SHALL support the following playback controls:
- **Play**: begin advancing the current event index at the configured speed
- **Pause**: stop advancing the index
- **Seek**: jump to a specific event index or event id
- **Step forward/backward**: advance or rewind by one event
- **Speed control**: set playback speed (0.5x, 1x, 2x, 5x)

#### Scenario: Play then pause
- **WHEN** the user presses Play, then Pause after 3 events have advanced
- **THEN** the engine SHALL stop at the 4th event (current index)
- **AND** SHALL emit a "position-changed" event with the current index

#### Scenario: Seek to event id
- **WHEN** the user seeks to event id "evt_0042"
- **THEN** the engine SHALL set the current index to the index of evt_0042
- **AND** SHALL emit a "position-changed" event

#### Scenario: Speed change
- **WHEN** the user sets speed to 5x during playback
- **THEN** the engine SHALL advance the index 5x faster than the 1x baseline

### Requirement: Playback position state

The engine SHALL maintain and expose the current playback position (event index and current event object). Subscribers SHALL be notified on every position change.

#### Scenario: Position query
- **WHEN** a subscriber queries the current position
- **THEN** the engine SHALL return the current event index and the current event object

#### Scenario: Position change notification
- **WHEN** the playback advances from event 5 to event 6
- **THEN** the engine SHALL emit a "position-changed" event with index 6 and the event 6 object

### Requirement: Playback completion

The engine SHALL emit a "completed" event when playback reaches the last event. The engine SHALL NOT auto-loop unless explicitly configured.

#### Scenario: Playback reaches end
- **WHEN** playback advances past the last event index
- **THEN** the engine SHALL emit a "completed" event
- **AND** SHALL set playback state to "stopped"
- **AND** SHALL position at the last event
```

## openspec/changes/replay-viewer-web/specs/replay-viewer-backend/spec.md

- Source: openspec/changes/replay-viewer-web/specs/replay-viewer-backend/spec.md
- Lines: 1-69
- SHA256: 5c5e61e53f24e7f10a459adac0d1313aed725dccfa5438b596e7ab1e670cbc8d

```md
## ADDED Requirements

### Requirement: HTTP API endpoints

The backend SHALL expose the following REST endpoints, each delegating to the #3 query API:
- `GET /api/sessions` → listSessions()
- `GET /api/sessions/:sessionId/events` → getSessionEvents(sessionId)
- `GET /api/sessions/:sessionId/tokens` → getSessionTokenSummary(sessionId)
- `GET /api/sessions/:sessionId/events/subtree/:eventId` → getEventSubtree(sessionId, eventId)

Query parameters SHALL be supported for filtering:
- `?from=<iso>&to=<iso>` on /events → queryEventsByTimeRange
- `?type=<csv>` on /events → queryEventsByType
- `?outcome=<csv>` on /events → queryEventsByOutcome

#### Scenario: List sessions
- **WHEN** a client requests `GET /api/sessions`
- **THEN** the backend SHALL return a JSON array of session summaries
- **AND** each summary SHALL include id, agent, model, started_at, ended_at, goal, event_count

#### Scenario: Get session events
- **WHEN** a client requests `GET /api/sessions/s1/events`
- **THEN** the backend SHALL return a JSON array of events in timestamp order
- **AND** each event SHALL include the parsed payload and tokens

#### Scenario: Filter by type
- **WHEN** a client requests `GET /api/sessions/s1/events?type=read_file,edit_file`
- **THEN** the backend SHALL return only events of type read_file or edit_file

### Requirement: Static file serving

The backend SHALL serve the built frontend static files from a configured directory (default `./src/viewer/frontend/dist`) at the root path `/`. When a non-API route is requested, the backend SHALL serve `index.html` (SPA fallback).

#### Scenario: Serve frontend
- **WHEN** a client requests `GET /`
- **THEN** the backend SHALL serve the frontend index.html

#### Scenario: SPA fallback
- **WHEN** a client requests `GET /sessions/s1` (a frontend route, not an API route)
- **THEN** the backend SHALL serve index.html
- **AND** the frontend router SHALL handle the route client-side

### Requirement: Error handling

The backend SHALL return appropriate HTTP status codes:
- 200 for successful queries
- 404 for non-existent sessions or events
- 400 for malformed query parameters
- 500 for internal errors (with a generic error message, no stack traces)

#### Scenario: Non-existent session
- **WHEN** a client requests `GET /api/sessions/nonexistent/events`
- **THEN** the backend SHALL return 404 with a JSON error body `{ error: "session not found" }`

#### Scenario: Malformed timestamp
- **WHEN** a client requests `GET /api/sessions/s1/events?from=not-a-date`
- **THEN** the backend SHALL return 400 with a JSON error body describing the invalid parameter

### Requirement: Database path configuration

The backend SHALL read the database path from the `REPLAY_DB_PATH` environment variable, defaulting to `./replay-db/replay.db`. The backend SHALL initialize the storage layer on startup with this path.

#### Scenario: Default database path
- **WHEN** the backend starts without REPLAY_DB_PATH set
- **THEN** the backend SHALL open `./replay-db/replay.db`

#### Scenario: Custom database path
- **WHEN** the backend starts with `REPLAY_DB_PATH=/data/replay.db`
- **THEN** the backend SHALL open `/data/replay.db`
```

## openspec/changes/replay-viewer-web/specs/replay-viewer-ui/spec.md

- Source: openspec/changes/replay-viewer-web/specs/replay-viewer-ui/spec.md
- Lines: 1-119
- SHA256: 2580cc4f4a1cdd0412994cfd673d1637cda938816718431cd53ec70d3ff379e4

[TRUNCATED]

```md
## ADDED Requirements

### Requirement: Three-pane layout

The UI SHALL render a three-pane layout:
- **Left pane (Timeline)**: chronological list of events with virtual scrolling
- **Middle pane (main view)**: switchable between Action Flow (default) and Token Statistics
- **Right pane (Detail Panel)**: full detail of the currently selected event

The panes SHALL be resizable via drag handles.

#### Scenario: Default layout
- **WHEN** the viewer loads a session
- **THEN** the three panes SHALL be visible with Timeline on the left, Action Flow in the middle, Detail Panel on the right
- **AND** pane proportions SHALL default to 25%/50%/25%

#### Scenario: Pane resize
- **WHEN** the user drags the handle between Timeline and the middle pane to the right
- **THEN** the Timeline pane SHALL widen and the middle pane SHALL narrow accordingly

### Requirement: Timeline event rendering

The Timeline SHALL render one row per event. Each row SHALL display:
- Event timestamp (relative to session start, e.g., "+12.3s")
- Event type icon (distinct per core type)
- One-line summary derived from type and payload (e.g., read_file → "Read /src/app.ts")

Nested events (parent_event_id set) SHALL be indented and their subtrees SHALL be collapsed by default, showing "+N nested events". Clicking a collapsed subtree SHALL expand it.

#### Scenario: read_file row
- **WHEN** a read_file event with payload `{ path: "/src/app.ts" }` is rendered
- **THEN** the row SHALL show the file icon and summary "Read /src/app.ts"

#### Scenario: Nested subtree collapsed
- **WHEN** an event has 5 nested child events
- **THEN** the Timeline SHALL show the parent event row
- **AND** SHALL show "+5 nested events" below it
- **AND** SHALL NOT render the children until expanded

#### Scenario: Virtual scrolling
- **WHEN** a session has 5000 events
- **THEN** the Timeline SHALL render only the visible rows plus a small overscan
- **AND** scrolling SHALL be smooth without full re-render

### Requirement: Action Flow middle view

The Action Flow view SHALL render the sequence of actions (from the actions array) as a vertical flow. Each action card SHALL display:
- Action type (e.g., "debug", "implement")
- Event count
- Time span (first to last event timestamp)
- Clicking an action SHALL seek the playback to the action's first event

#### Scenario: Action card display
- **WHEN** an action of type "debug" with 8 events is rendered
- **THEN** the card SHALL show "debug", "8 events", and the time span
- **AND** clicking it SHALL seek playback to the first event

#### Scenario: Session with no actions
- **WHEN** a session has an empty actions array
- **THEN** the Action Flow view SHALL show a placeholder "No actions recorded (events may be grouped post-hoc by analysis)"

### Requirement: Token statistics middle view

The Token Statistics view SHALL display aggregated token usage from the session's token summary:
- Total input tokens
- Total output tokens
- Total cache_read tokens
- Total cache_write tokens
- Total cost (USD)
- A simple bar chart breaking down tokens by llm_call event (optional, stretch)

#### Scenario: Token summary display
- **WHEN** the Token Statistics view is shown for a session with token data
- **THEN** the view SHALL display the five totals
- **AND** cost SHALL be formatted as USD currency

#### Scenario: Session with no llm_call events
- **WHEN** the Token Statistics view is shown for a session with zero llm_call events
- **THEN** all totals SHALL display as 0
- **AND** a note SHALL indicate "No LLM calls in this session"
```

Full source: openspec/changes/replay-viewer-web/specs/replay-viewer-ui/spec.md

