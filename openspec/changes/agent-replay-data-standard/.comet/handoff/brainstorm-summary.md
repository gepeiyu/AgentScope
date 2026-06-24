# Brainstorm Summary

- Change: agent-replay-data-standard
- Date: 2026-06-25

## 确认的技术方案

本 change 是纯 schema + 文档产物（agent-replay.json v0.1.0 数据标准 + 五层模型），无运行时代码。实现方案由以下 5 项已确认决策构成：

1. **引用完整性校验**：纯 JSON Schema（结构）+ 独立 TS 校验器 `validateReferential(doc)`（跨文档 ID 解析、循环检测）。职责分离，schema 可被任意语言消费者复用。
2. **Schema 文件组织**：每核心类型独立 payload schema 文件 `schemas/events/<type>.schema.json` × 8，顶层 `schemas/agent-replay.schema.json` 用 `oneOf` 按 type 分支 $ref 到子文件。adapter 可单独 $ref 单事件 payload。
3. **tokens 放置约束**：envelope 字段对所有事件共用（tokens optional）；"仅 llm_call 有 tokens"由独立校验器 `validateTokensPlacement(doc)` 负责。
4. **测试栈**：Node 20 内置 `node:test` + `node:assert` + ajv 8.x（draft-07）。零额外测试框架依赖。
5. **负面用例组织**：11 个负面用例落地 `test/fixtures/invalid/*.json`，测试遍历目录断言全部校验失败。文件名即用例名。

校验器组合：`ajv.validate(schema, doc)` + `validateReferential(doc)` + `validateTokensPlacement(doc)`，三者全部通过即文档有效。

## 关键取舍与风险

- **[取舍] 三层校验（schema + referential + tokens-placement）vs 单一 schema** → 接受：JSON Schema 无法表达跨文档引用与 type 依赖约束，职责分离是标准做法（OTel 同此）
- **[取舍] 每类型独立文件 vs 单文件 definitions** → 接受文件数多：每个 <50 行聚焦，adapter 可单事件校验，v0.2 扩展清晰
- **[风险] ajv $ref 跨文件解析配置错误** → Mitigation: 测试中用 `ajv.addSchema()` 预加载 8 个 payload schema，$ref 用 `$id` 引用；CI 断言所有样例通过
- **[风险] 负面用例与 spec 场景漂移** → Mitigation: 每个负面文件头部注释标注对应 spec scenario；spec 新增场景时同步增补负面文件
- **[风险] semver regex 校验过严或过松** → Mitigation: 用标准 semver 正则 `^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$`，测试覆盖 0.1.0/1.0.0/0.0.1 正面与 1.0/0.1 负面

## 测试策略

- **正面测试**：3 个样例文档（minimal/claude-code-session/extension-event）通过三层校验
- **负面测试**：11 个负面文件，每个期望校验失败且错误信息匹配预期类型
- **校验器单元测试**：`validateReferential` 与 `validateTokensPlacement` 各自独立测试，覆盖循环、孤儿引用、tokens 误放
- **Schema 自检**：测试启动时断言 8 个 payload schema 与顶层 schema 加载成功、$ref 解析无误
- **运行方式**：`npm test` → `node --test test/`

## Spec Patch

无。已确认 5 项实现决策均不改变 delta spec 的需求或验收场景，仅在 design.md 层面补充实现细节。spec 中的"循环引用"场景已明确"JSON Schema 无法表达，记录为校验器责任"，与方案 A 一致，无需回写 spec。
