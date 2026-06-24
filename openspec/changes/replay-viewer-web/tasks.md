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
