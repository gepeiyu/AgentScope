# replay-event-types Specification

## Purpose
TBD - created by archiving change agent-replay-data-standard. Update Purpose after archive.
## Requirements
### Requirement: Core event type enumeration

The standard SHALL define the following core event types. Every adapter MUST be able to emit these types when the underlying agent performs the corresponding action:
- `read_file` — agent reads a file
- `edit_file` — agent modifies a file
- `search_code` — agent searches code or files
- `run_test` — agent runs a test command
- `open_browser` — agent opens a browser or URL
- `call_api` — agent calls an external API
- `llm_call` — agent invokes the LLM (carries token accounting)
- `decision` — agent records a key decision point

#### Scenario: Core type recognized
- **WHEN** an event has `type` set to one of the core enum values
- **THEN** the event payload SHALL be validated against the corresponding core payload schema
- **AND** no `payload_schema_ref` field SHALL be required

#### Scenario: Unknown core type
- **WHEN** an event has `type` set to a value that is neither a core enum nor an `ext:` extension
- **THEN** the document SHALL be invalid
- **AND** validation SHALL fail with an unknown-type error

### Requirement: Core payload schemas

Each core event type SHALL have a defined payload schema:
- `read_file`: `{ path: string (required), bytes: integer (optional) }`
- `edit_file`: `{ path: string (required), diff: string (required), bytes_added: integer (optional), bytes_removed: integer (optional) }`
- `search_code`: `{ query: string (required), scope: string (optional), match_count: integer (optional) }`
- `run_test`: `{ command: string (required), exit_code: integer (required), duration_ms: integer (optional) }`
- `open_browser`: `{ url: string (required), purpose: string (optional) }`
- `call_api`: `{ endpoint: string (required), method: string (required), status_code: integer (optional), duration_ms: integer (optional) }`
- `llm_call`: `{ messages_count: integer (optional) }` — token data rides in the envelope `tokens` field
- `decision`: `{ chosen: string (required), rejected: array of strings (optional), rationale: string (optional) }`

#### Scenario: read_file payload validation
- **WHEN** an event of type `read_file` has a payload missing the `path` field
- **THEN** validation SHALL fail with a missing-required-field error naming `path`

#### Scenario: edit_file payload with diff
- **WHEN** an event of type `edit_file` has `path` and `diff` fields
- **THEN** the event SHALL be valid
- **AND** `bytes_added` and `bytes_removed` MAY be omitted

### Requirement: Extension event types

Adapters MAY emit events for agent-specific actions not covered by core types using the extension namespace. An extension type SHALL have the form `ext:<adapter>:<name>` where `<adapter>` matches the session's `agent` field and `<name>` is a lowercase kebab-case identifier.

Extension event payloads SHALL be freeform (no schema enforcement by the core standard). An extension event MAY include a `payload_schema_ref` field (string) pointing to an external schema URI or path for consumers that wish to validate.

#### Scenario: Extension type accepted
- **WHEN** an event has `type` `ext:claude-code:plan-tool`
- **THEN** the event SHALL be accepted as valid
- **AND** the payload SHALL NOT be validated against any core schema
- **AND** `payload_schema_ref` MAY be present or absent

#### Scenario: Malformed extension type
- **WHEN** an event has `type` `ext:claude-code` (missing name segment)
- **THEN** the document SHALL be invalid
- **AND** validation SHALL fail with a malformed-extension-type error

### Requirement: Token accounting on llm_call events

The `tokens` field SHALL be present on every `llm_call` event and SHALL contain:
- `input` (integer, required) — input tokens consumed
- `output` (integer, required) — output tokens generated
- `cache_read` (integer, optional) — tokens served from cache
- `cache_write` (integer, optional) — tokens written to cache
- `cost_usd` (number, optional) — estimated cost in USD

The `tokens` field SHALL NOT be present on non-`llm_call` core events.

#### Scenario: llm_call with full token data
- **WHEN** an `llm_call` event includes `tokens` with `input`, `output`, `cache_read`, `cache_write`, and `cost_usd`
- **THEN** the event SHALL be valid

#### Scenario: llm_call missing tokens
- **WHEN** an `llm_call` event omits the `tokens` field
- **THEN** the document SHALL be invalid
- **AND** validation SHALL fail with a missing-tokens error

#### Scenario: Non-llm_call carrying tokens
- **WHEN** a `read_file` event includes a `tokens` field
- **THEN** the document SHALL be invalid
- **AND** validation SHALL fail with an unexpected-tokens error

