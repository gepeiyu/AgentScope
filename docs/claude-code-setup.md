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
