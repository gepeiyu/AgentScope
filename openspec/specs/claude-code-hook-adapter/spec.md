# claude-code-hook-adapter Specification

## Purpose
TBD - created by archiving change claude-code-event-collector. Update Purpose after archive.
## Requirements
### Requirement: Hook registration and lifecycle

The adapter SHALL register Claude Code hooks (PreToolUse, PostToolUse, Stop, SessionStart) via the project's `.claude/settings.json` hook configuration. The adapter SHALL receive hook payloads as JSON on stdin and emit normalized events to an in-memory accumulator.

#### Scenario: SessionStart hook
- **WHEN** Claude Code fires SessionStart hook
- **THEN** the adapter SHALL initialize a session accumulator with `started_at` set to the hook timestamp
- **AND** SHALL record `agent: "claude-code"` and `agent_version` from the hook payload

#### Scenario: Stop hook triggers document emission
- **WHEN** Claude Code fires Stop hook
- **THEN** the adapter SHALL set `ended_at` on the session
- **AND** SHALL emit the complete `agent-replay.json` document to the configured output path

### Requirement: Tool call capture via PreToolUse/PostToolUse

The adapter SHALL capture tool invocations by pairing PreToolUse and PostToolUse hooks. Each tool call SHALL produce one event with:
- `type` derived from the tool name via the mapping table
- `timestamp` from the PreToolUse hook
- `outcome` derived from PostToolUse status (`success` if exit 0, `failure` otherwise)
- `payload` populated from the tool's input parameters

#### Scenario: Read tool captured as read_file
- **WHEN** Claude Code invokes the Read tool with `{ file_path: "/src/app.ts" }`
- **THEN** the adapter SHALL emit an event with `type: "read_file"` and `payload: { path: "/src/app.ts" }`

#### Scenario: Failed Bash command
- **WHEN** a Bash tool call exits with non-zero code
- **THEN** the adapter SHALL set `outcome: "failure"` on the event
- **AND** SHALL include the exit code in the payload

### Requirement: Nested tool call tracking

When Claude Code invokes the Task tool (sub-agent), the adapter SHALL track nested tool calls by setting `parent_event_id` on the sub-agent's events to the Task tool event's `id`.

#### Scenario: Sub-agent tool call
- **WHEN** the Task tool spawns a sub-agent that performs a Read
- **THEN** the sub-agent's Read event SHALL have `parent_event_id` set to the Task event's `id`
- **AND** nesting depth SHALL NOT be bounded

### Requirement: Tool name to core type mapping

The adapter SHALL maintain a static mapping from Claude Code tool names to `agent-replay.json` core event types:
- Read → read_file
- Edit, Write → edit_file
- Glob, Grep → search_code
- Bash → run_test (if command matches test framework) or call_api (otherwise)
- WebFetch, WebSearch → open_browser
- Task → triggers nested event tree (extension type `ext:claude-code:task`)

Tools without a core mapping SHALL be emitted as `ext:claude-code:<lowercase-tool-name>` extension events.

#### Scenario: Edit tool mapped to edit_file
- **WHEN** the Edit tool is invoked with a file path and diff
- **THEN** the adapter SHALL emit `type: "edit_file"` with `payload: { path, diff }`

#### Scenario: Plan tool emitted as extension
- **WHEN** the Plan tool is invoked
- **THEN** the adapter SHALL emit `type: "ext:claude-code:plan-tool"` (no core mapping)
- **AND** the payload SHALL be freeform

