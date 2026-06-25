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
  if (toolName === undefined) return 'ext:claude-code:unknown';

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
