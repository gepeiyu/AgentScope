# Brainstorm Summary

- Change: replay-viewer-web
- Date: 2026-06-25

## 确认的技术方案

基于 OpenSpec 7 项决策 + 6 项 brainstorming 补充决策，实现 Web Replay Viewer。

模块结构：`src/viewer/backend/`（Express + TS）、`src/viewer/frontend/`（Vite + React 18 + TS）、`src/viewer/shared/`（前后端共享类型）。Backend 直接 import #3 的 `src/storage/sqlite/index.js`。

数据流：用户访问 `/` → SessionListPage 调 `GET /api/sessions` → 选 session → `/sessions/:id` → ViewerPage → ReplayEngine.load() 调 `/api/sessions/:id/events` + `/tokens` → 三栏 UI 渲染 + PlaybackBar 控制。

## 已确认事实

- **代码组织**：单仓库双项目。backend 独立 tsconfig（NodeNext），frontend 独立 tsconfig（Bundler）。`shared/types.ts` 只导出 type。
- **前端状态管理**：React Context + useReducer。ReplayEngine 是 EventEmitter class，通过 `useSyncExternalStore` 桥接到 Context。无 Zustand。
- **Play 推进机制**：setInterval 驱动。`BASE_INTERVAL_MS = 1000`，间隔 = `BASE / speed`。0.5x=2000ms、1x=1000ms、2x=500ms、5x=200ms。Pause = clearInterval。
- **会话选择入口**：SessionListPage（`/`）+ ViewerPage（`/sessions/:id`）。react-router-dom 6。URL 可深链。
- **后端端口**：默认 3000，`REPLAY_VIEWER_PORT` 环境变量覆盖。三脚本：`viewer:dev`（并行 tsx watch + vite）、`viewer:build`（vite build + tsc backend）、`viewer:start`（node backend dist）。
- **前端测试**：Vitest + React Testing Library + MSW。jsdom 环境。不用 Playwright。
- **后端测试**：Vitest + supertest + 临时文件 DB。每例 beforeEach openDatabase(tmp) + importDocument(fixture)，afterEach closeDatabase + 删文件。
- **Replay Engine 测试**：Vitest + fake timers（vi.useFakeTimers）+ MSW mock API。
- **OpenSpec 7 决策**：React+Vite+TS / Express 薄后端 / 索引式回放 / 三栏中间可切换 / 嵌套树缩进折叠 / react-window 虚拟滚动 / react-diff-viewer。

## 关键取舍与风险

- 过滤组合（from+type+outcome 同时）后端 JS 层取交集：v0.1 事件 ≤ 数千可接受
- react-window 与嵌套折叠：Timeline 内部维护"展开后扁平行列表"
- #3 DatabaseNotOpenError：backend 启动时强制 openDatabase，失败直接退出
- edit_file 大 diff：> 1000 行截断显示
- 不做柱状图（Token Statistics stretch goal 留 #5）
- 不做 Playwright（jsdom + MSW 足够 v0.1）

## 测试策略

- 后端：supertest + 临时 DB，覆盖各端点 + 404/400/500 + SPA fallback + 过滤组合
- Engine：Vitest + fake timers，覆盖 load/play/pause/seek/step/speed/completed
- 前端组件：RTL + MSW，覆盖 Timeline 行渲染（每种核心类型）、嵌套折叠、Detail Panel diff、PlaybackBar
- E2E：jsdom 模拟完整流程（加载 → Play → Seek → Detail 切换），复用 #3 fixture `test/fixtures/storage/valid-document.json`

## Spec Patch

无。6 项 brainstorming 决策是对 delta spec 的实现层补充，不修改 OpenSpec 3 个 capability（replay-engine / replay-viewer-ui / replay-viewer-backend）的需求与验收场景。
