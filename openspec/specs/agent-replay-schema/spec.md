# agent-replay-schema Specification

## Purpose
TBD - created by archiving change agent-replay-data-standard. Update Purpose after archive.
## Requirements
### Requirement: Top-level replay document structure

An `agent-replay.json` document SHALL be a JSON object with the following top-level fields:
- `schema_version` (string, semver, required) — the data standard version this document conforms to
- `session` (object, required) — session metadata per the session-metadata requirement
- `events` (array of event objects, required, minimum 1) — atomic events in chronological order
- `actions` (array of action objects, optional) — aggregation units; MAY be empty or omitted when derivation is deferred
- `decisions` (array of decision objects, optional) — key decision points; MAY be empty or omitted

#### Scenario: Minimal valid document
- **WHEN** a document contains only `schema_version`, `session`, and `events`
- **THEN** the document SHALL be valid against the top-level schema
- **AND** `actions` and `decisions` SHALL be treated as empty arrays

#### Scenario: Document with aggregations
- **WHEN** a document includes `actions` and `decisions` arrays
- **THEN** each action's `event_ids` SHALL reference event IDs that exist in `events`
- **AND** each decision's `id` referenced by events' `decision_id` SHALL exist in `decisions`

### Requirement: Session metadata

The `session` object SHALL contain:
- `id` (string, required) — session-unique identifier; event IDs are scoped to this session
- `agent` (string, required) — adapter identifier from the adapter registry (e.g., `claude-code`)
- `agent_version` (string, required) — version of the adapter that produced the session
- `model` (string, required) — model identifier used for the primary LLM (e.g., `claude-opus-4-7`)
- `started_at` (ISO 8601 timestamp, required) — session start time
- `ended_at` (ISO 8601 timestamp, optional) — session end time; omitted if session is ongoing
- `goal` (string, optional) — free-text description of the session's objective

#### Scenario: Completed session
- **WHEN** a session has finished
- **THEN** both `started_at` and `ended_at` SHALL be present
- **AND** `ended_at` SHALL be greater than or equal to `started_at`

#### Scenario: In-progress session
- **WHEN** a session is still running when the document is emitted
- **THEN** `ended_at` SHALL be omitted
- **AND** the document SHALL still be valid

### Requirement: Event envelope fields

Every event object SHALL contain the following envelope fields:
- `id` (string, required) — session-unique event identifier
- `timestamp` (ISO 8601, required) — when the event occurred
- `type` (string, required) — event type; either a core enum value or an `ext:<adapter>:<name>` extension
- `outcome` (enum: `success` | `failure` | `cancelled`, required) — result of the event

Every event object MAY contain:
- `action_id` (string, optional) — hints which action this event belongs to; the action MUST exist in `actions` if present
- `decision_id` (string, optional) — hints which decision this event is part of; the decision MUST exist in `decisions` if present
- `parent_event_id` (string, optional) — parent event for nested tool calls; forms an unbounded tree; the referenced event MUST exist in `events`
- `tokens` (object, optional) — token accounting, present only on `llm_call` events per the token-accounting requirement

#### Scenario: Top-level event
- **WHEN** an event is a top-level action by the agent
- **THEN** `parent_event_id` SHALL be omitted or null
- **AND** `action_id` and `decision_id` MAY be omitted

#### Scenario: Nested tool call
- **WHEN** an agent tool spawns a sub-agent or nested tool
- **THEN** the nested event SHALL set `parent_event_id` to the parent event's `id`
- **AND** nesting depth SHALL NOT be bounded by the schema

### Requirement: Schema versioning

The data standard SHALL use semantic versioning (semver) for `schema_version`.
- v0.x versions MAY introduce breaking changes between minor versions
- v1.0+ SHALL follow semver compatibility rules

The standard SHALL ship a machine-readable JSON Schema file per version, located at `schemas/agent-replay.schema.json`, that validates the top-level document structure and core event payloads.

#### Scenario: Unknown schema version
- **WHEN** a consumer receives a document with `schema_version` it does not recognize
- **THEN** the consumer SHALL reject the document with a clear version-mismatch error
- **AND** SHALL NOT attempt to parse events

#### Scenario: Machine-readable schema available
- **WHEN** a consumer needs to validate a document
- **THEN** a JSON Schema file SHALL be available at `schemas/agent-replay.schema.json`
- **AND** validation SHALL pass for any conformant document

### Requirement: Event identifier scoping

Event `id` values SHALL be unique within a single session. The standard SHALL NOT require globally unique identifiers. Cross-session merging SHALL be performed by composing `session.id` with event `id` into a composite key, handled by storage layers, not by the schema.

#### Scenario: Duplicate IDs within a session
- **WHEN** two events in the same session share an `id`
- **THEN** the document SHALL be invalid
- **AND** validation SHALL fail with a duplicate-id error

#### Scenario: Same ID across sessions
- **WHEN** two different sessions both contain an event with `id` `evt_0001`
- **THEN** each document SHALL be individually valid
- **AND** cross-session consumers SHALL disambiguate using `session.id`

