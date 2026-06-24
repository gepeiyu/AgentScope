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

- **[Risk] 大量事件（>10K）前端性能** → Mitigation: 虚拟滚动 + 后端分页查询；v0.1 单会话通常 <10K
- **[Risk] 嵌套树深层展开 UI 失控** → Mitigation: 默认折叠 + 缩进上限提示（超过 N 层显示 "..."）
- **[Risk] #3 查询 API 未就绪阻塞前端开发** → Mitigation: 用 mock 数据并行开发，#3 就绪后切换
- **[Trade-off] 索引式回放牺牲了"真实节奏感"** → 接受：可观测性优先于沉浸感
- **[Trade-off] 薄后端无业务逻辑，未来扩展需重构** → 接受：v0.1 简单优先，#5 分析功能可能引入服务端计算

## Migration Plan

无迁移——新功能。启动后端服务 + 前端开发服务器即可使用。生产部署为后端 serve 前端静态文件。

## Open Questions

- **回放速度档位**：0.5x/1x/2x/5x 是否足够？是否需要"跳过无事件间隔"模式？留给 build 阶段 UX 调优
- **会话选择入口**：v0.1 用 session 列表页，还是直接 URL 带 session_id？倾向列表页 + URL 深链
- **前端状态管理**：React Context 够用，还是需要 Zustand？v0.1 倾向 Context，复杂度低
- **后端端口与部署**：默认端口？是否提供 Dockerfile？v0.1 倾向默认 3000 + 简单 node 启动
