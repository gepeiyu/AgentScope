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
