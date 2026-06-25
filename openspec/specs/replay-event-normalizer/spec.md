# replay-event-normalizer Specification

## Purpose
TBD - created by archiving change claude-code-event-collector. Update Purpose after archive.
## Requirements
### Requirement: Raw event to envelope mapping

The normalizer SHALL map each raw Claude Code event (from Hook or Transcript) to an `agent-replay.json` event object with all required envelope fields: `id`, `timestamp`, `type`, `outcome`. Optional fields (`action_id`, `decision_id`, `parent_event_id`, `tokens`) SHALL be populated only when the source data provides them.

#### Scenario: Hook event normalized
- **WHEN** a PreToolUse/PostToolUse hook pair is received for a Read tool
- **THEN** the normalizer SHALL produce an event with `id` (sequential), `timestamp` (from PreToolUse), `type: "read_file"`, `outcome` (from PostToolUse status)

#### Scenario: Transcript LLM call normalized
- **WHEN** a transcript LLM response entry is parsed
- **THEN** the normalizer SHALL produce an `llm_call` event with `tokens` populated from the transcript

### Requirement: Sequential event ID assignment

The normalizer SHALL assign event IDs in the form `evt_<4-digit-counter>` (e.g., `evt_0001`, `evt_0002`), incrementing monotonically as events are processed. IDs SHALL be unique within the session.

#### Scenario: ID uniqueness
- **WHEN** 100 events are normalized in a session
- **THEN** each event SHALL have a unique `evt_NNNN` ID
- **AND** IDs SHALL be assigned in processing order

### Requirement: Outcome derivation

The normalizer SHALL derive event `outcome` from source signals:
- Hook PostToolUse exit code 0 → `success`
- Hook PostToolUse non-zero exit → `failure`
- Hook PreToolUse received but no PostToolUse (interrupted) → `cancelled`
- Transcript entries without status → default `success`

#### Scenario: Interrupted tool call
- **WHEN** a PreToolUse hook fires but no matching PostToolUse arrives
- **THEN** the normalizer SHALL set `outcome: "cancelled"`

### Requirement: Payload shaping per core type

The normalizer SHALL shape the `payload` object according to the core type's schema:
- read_file: extract `path` from tool input; include `bytes` if available
- edit_file: extract `path` and `diff`; include `bytes_added`/`bytes_removed` if computable
- search_code: extract `query`; include `scope` and `match_count` if available
- run_test: extract `command` and `exit_code`; include `duration_ms` if available
- open_browser: extract `url`; include `purpose` if available
- call_api: extract `endpoint` and `method`; include `status_code` and `duration_ms`
- llm_call: no payload fields required (token data in envelope)
- decision: extract `chosen`, `rejected`, `rationale` from Plan tool output

#### Scenario: edit_file payload shaped
- **WHEN** an Edit tool call has input `{ file_path: "/a.ts", old_string: "x", new_string: "y" }`
- **THEN** the normalizer SHALL produce `payload: { path: "/a.ts", diff: "<computed unified diff>" }`

#### Scenario: Extension event payload freeform
- **WHEN** a tool has no core mapping (e.g., Plan)
- **THEN** the normalizer SHALL pass through the raw tool input as freeform `payload`
- **AND** SHALL NOT validate against any core schema

