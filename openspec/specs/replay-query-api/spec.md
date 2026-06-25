# replay-query-api Specification

## Purpose
TBD - created by archiving change replay-storage-sqlite. Update Purpose after archive.
## Requirements
### Requirement: List sessions query

The query API SHALL provide a `listSessions()` function returning all sessions ordered by `started_at` descending. Each result SHALL include session id, agent, model, started_at, ended_at, goal, and event_count.

#### Scenario: List all sessions
- **WHEN** `listSessions()` is called on a database with 3 sessions
- **THEN** the result SHALL contain 3 session summaries
- **AND** sessions SHALL be ordered by started_at descending
- **AND** each summary SHALL include event_count computed from the event table

### Requirement: Get session event tree

The query API SHALL provide `getSessionEvents(sessionId)` returning all events for a session, ordered by timestamp ascending. Each event SHALL include all envelope fields, the full payload (parsed from payload_json), tokens (parsed from tokens_json), and parent_event_id for tree reconstruction.

#### Scenario: Full event tree retrieved
- **WHEN** `getSessionEvents("s1")` is called for a session with 50 events
- **THEN** the result SHALL contain 50 event objects in timestamp order
- **AND** each event SHALL include the parsed payload object
- **AND** parent_event_id SHALL be present for nested events

#### Scenario: Non-existent session
- **WHEN** `getSessionEvents("nonexistent")` is called
- **THEN** the result SHALL be an empty array
- **AND** no error SHALL be thrown

### Requirement: Time-range query

The query API SHALL provide `queryEventsByTimeRange(sessionId, fromTimestamp, toTimestamp)` returning events within the inclusive time range, ordered by timestamp.

#### Scenario: Time-range filter
- **WHEN** `queryEventsByTimeRange("s1", "2026-06-24T10:00:00Z", "2026-06-24T11:00:00Z")` is called
- **THEN** the result SHALL contain only events with timestamp between from and to (inclusive)
- **AND** SHALL use idx_event_session_time

### Requirement: Event type filter query

The query API SHALL provide `queryEventsByType(sessionId, types[])` returning events whose `type` matches any of the provided types.

#### Scenario: Filter by core types
- **WHEN** `queryEventsByType("s1", ["read_file", "edit_file"])` is called
- **THEN** the result SHALL contain only events of type read_file or edit_file
- **AND** SHALL use idx_event_session_type

#### Scenario: Filter by extension type
- **WHEN** `queryEventsByType("s1", ["ext:claude-code:plan-tool"])` is called
- **THEN** the result SHALL contain matching extension events

### Requirement: Outcome filter query

The query API SHALL provide `queryEventsByOutcome(sessionId, outcomes[])` returning events whose `outcome` matches any of the provided outcomes (`success`, `failure`, `cancelled`).

#### Scenario: Filter failures
- **WHEN** `queryEventsByOutcome("s1", ["failure", "cancelled"])` is called
- **THEN** the result SHALL contain only failed or cancelled events

### Requirement: Nested tree traversal

The query API SHALL provide `getEventSubtree(sessionId, eventId)` returning the specified event and all its descendants (transitively, via parent_event_id), using a recursive CTE.

#### Scenario: Subtree retrieval
- **WHEN** `getEventSubtree("s1", "evt_0001")` is called and evt_0001 has 3 levels of nested children
- **THEN** the result SHALL contain evt_0001 and all transitive descendants
- **AND** each descendant's parent_event_id SHALL reference an event within the returned set

#### Scenario: Leaf event subtree
- **WHEN** `getEventSubtree("s1", "evt_0099")` is called and evt_0099 has no children
- **THEN** the result SHALL contain only evt_0099

### Requirement: Token aggregation query

The query API SHALL provide `getSessionTokenSummary(sessionId)` returning aggregated token usage for a session: total input, total output, total cache_read, total cache_write, total cost_usd, computed by summing across all llm_call events.

#### Scenario: Token summary
- **WHEN** `getSessionTokenSummary("s1")` is called for a session with 5 llm_call events
- **THEN** the result SHALL include summed totals across all 5 events
- **AND** cost_usd total SHALL be the sum of per-call costs

#### Scenario: Session with no llm_call events
- **WHEN** `getSessionTokenSummary("s1")` is called for a session with zero llm_call events
- **THEN** all totals SHALL be 0 (or omitted)

