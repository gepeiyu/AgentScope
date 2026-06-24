# replay-aggregation-model Specification

## Purpose
TBD - created by archiving change agent-replay-data-standard. Update Purpose after archive.
## Requirements
### Requirement: Five-layer aggregation model

The standard SHALL define five aggregation layers, from atomic to replayable:
1. **Event** — atomic unit; the only required layer; carried in the `events` array
2. **Action** — a group of events forming a logical action (e.g., "debug"); carried in `actions`; optional
3. **Decision** — a key branching point where the agent chose one path over others; carried in `decisions`; optional
4. **Session** — one complete work session; represented by the `session` object; exactly one per document
5. **Replay** — the document itself; a replayable artifact of one session

#### Scenario: Layers present
- **WHEN** a document contains `session`, `events`, `actions`, and `decisions`
- **THEN** all five layers SHALL be represented
- **AND** each layer SHALL reference the layer below it (actions reference events; decisions reference actions or events)

#### Scenario: Events-only document
- **WHEN** a document contains only `session` and `events`
- **THEN** the Event, Session, and Replay layers SHALL be present
- **AND** the Action and Decision layers SHALL be considered empty (derivable later)

### Requirement: Action aggregation structure

An action object SHALL contain:
- `id` (string, required) — session-unique action identifier
- `type` (string, required) — action category (e.g., `debug`, `implement`, `refactor`, `test`); freeform but SHOULD use lowercase kebab-case
- `event_ids` (array of strings, required, minimum 1) — ordered list of event IDs belonging to this action
- `decision_id` (string, optional) — the decision this action implements, if any

Events MAY carry an `action_id` hint pointing to an action. When an action exists, every event with that `action_id` SHALL be listed in the action's `event_ids`.

#### Scenario: Action with hinted events
- **WHEN** events carry `action_id: "act_02"` and an action with `id: "act_02"` exists
- **THEN** all such events SHALL appear in the action's `event_ids` array
- **AND** the order of `event_ids` SHALL match the events' chronological order

#### Scenario: Orphan action_id hint
- **WHEN** an event carries `action_id: "act_99"` but no action with that id exists
- **THEN** the document SHALL be invalid
- **AND** validation SHALL fail with an unresolved-action-reference error

### Requirement: Decision aggregation structure

A decision object SHALL contain:
- `id` (string, required) — session-unique decision identifier
- `chosen` (string, required) — the option or path selected
- `rejected` (array of strings, optional) — options considered but not chosen
- `rationale` (string, optional) — free-text reasoning
- `timestamp` (ISO 8601, optional) — when the decision was made

Decisions MAY be emitted inline (via a `decision` event or by setting `decision_id` on events) or derived retrospectively by analysis layers. The standard SHALL NOT mandate which approach an adapter uses.

#### Scenario: Inline decision via decision event
- **WHEN** an adapter emits an event of type `decision` with payload `{ chosen: "redis", rejected: ["postgres"] }`
- **THEN** a corresponding entry SHALL exist in the `decisions` array
- **AND** the decision's `id` MAY be referenced by other events' `decision_id`

#### Scenario: Retrospective decision derivation
- **WHEN** no `decision` events were emitted but an analysis layer derives a decision post-hoc
- **THEN** the derived decision SHALL be added to the `decisions` array
- **AND** events the decision covers SHALL have their `decision_id` populated

### Requirement: Aggregation reference integrity

The standard SHALL require referential integrity across aggregation layers:
- Every `action_id` on an event MUST resolve to an action in `actions`
- Every `decision_id` on an event or action MUST resolve to a decision in `decisions`
- Every `parent_event_id` on an event MUST resolve to another event in `events`
- Every `event_id` in an action's `event_ids` MUST resolve to an event in `events`
- No circular references SHALL exist in `parent_event_id` chains

#### Scenario: Valid references
- **WHEN** all cross-layer references resolve to existing objects
- **THEN** the document SHALL be valid

#### Scenario: Circular parent chain
- **WHEN** event A's `parent_event_id` points to B, and B's points to A
- **THEN** the document SHALL be invalid
- **AND** validation SHALL fail with a circular-reference error

### Requirement: Replay as replayable artifact

A Replay (the document itself) SHALL be self-contained: a consumer SHALL be able to reconstruct and replay the session timeline using only the document's contents, without access to the original agent or adapter.

The document SHALL include enough event payload detail to render each event in a timeline view. Specifically, every event SHALL have a human-readable representation derivable from its `type` and `payload` (e.g., `read_file` renders as "Read <path>").

#### Scenario: Self-contained replay
- **WHEN** a consumer loads a valid `agent-replay.json` document
- **THEN** the consumer SHALL be able to render the full session timeline without external data
- **AND** each event SHALL produce a human-readable description

#### Scenario: Minimal replayable document
- **WHEN** a document contains one session and one `read_file` event
- **THEN** the document SHALL be a valid Replay
- **AND** a consumer SHALL render at least one timeline entry

