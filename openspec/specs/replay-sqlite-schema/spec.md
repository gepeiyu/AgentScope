# replay-sqlite-schema Specification

## Purpose
TBD - created by archiving change replay-storage-sqlite. Update Purpose after archive.
## Requirements
### Requirement: Database schema definition

The storage layer SHALL define a SQLite schema with four primary tables:
- `session`: id (PK), agent, agent_version, model, started_at, ended_at, goal, document_hash
- `event`: session_id (FK), event_id, timestamp, type, outcome, parent_event_id, action_id, decision_id, payload_json, payload_path, payload_command, payload_url, tokens_json; composite PK (session_id, event_id)
- `action`: session_id (FK), action_id, type, decision_id; PK (session_id, action_id)
- `decision`: session_id (FK), decision_id, chosen, rejected_json, rationale, timestamp; PK (session_id, decision_id)

#### Scenario: Schema creation
- **WHEN** the storage layer initializes a new database file
- **THEN** all four tables SHALL be created with the specified columns and primary keys
- **AND** foreign keys SHALL reference session.id

### Requirement: Indexes for query performance

The schema SHALL define the following indexes:
- `idx_event_session_time` on event(session_id, timestamp) — time-range queries within a session
- `idx_event_session_type` on event(session_id, type) — type filtering within a session
- `idx_event_parent` on event(session_id, parent_event_id) — nested tree traversal
- `idx_action_session` on action(session_id)
- `idx_decision_session` on decision(session_id)

#### Scenario: Time-range query uses index
- **WHEN** a query filters events by session_id and timestamp range
- **THEN** the query SHALL use idx_event_session_time
- **AND** SHALL NOT require a full table scan

### Requirement: Foreign key enforcement

The schema SHALL enable SQLite foreign key enforcement (`PRAGMA foreign_keys = ON`). Event rows SHALL reference valid session ids; action/decision rows SHALL reference valid session ids; event.parent_event_id SHALL reference a valid event in the same session or be null.

#### Scenario: Orphan event rejected
- **WHEN** an event row is inserted with a session_id not in the session table
- **THEN** the insert SHALL fail with a foreign key constraint error

#### Scenario: Self-referential parent within session
- **WHEN** an event's parent_event_id references another event in the same session
- **THEN** the insert SHALL succeed
- **AND** the parent event SHALL exist in the same session

### Requirement: Payload dual storage

Event rows SHALL store payload in two forms:
- `payload_json` (TEXT, required) — the complete payload object as JSON
- `payload_path`, `payload_command`, `payload_url` (TEXT, optional) — extracted index columns populated from the payload based on event type:
  - read_file, edit_file → payload_path = payload.path
  - run_test → payload_command = payload.command
  - open_browser → payload_url = payload.url
  - call_api → payload_url = payload.endpoint
  - other types → extracted columns null

#### Scenario: read_file payload extracted
- **WHEN** an event of type read_file has payload `{ path: "/a.ts" }`
- **THEN** payload_json SHALL be `'{"path":"/a.ts"}'`
- **AND** payload_path SHALL be `/a.ts`

#### Scenario: Extension event payload not extracted
- **WHEN** an event of type `ext:claude-code:plan-tool` has a freeform payload
- **THEN** payload_json SHALL contain the full payload
- **AND** payload_path, payload_command, payload_url SHALL be null

