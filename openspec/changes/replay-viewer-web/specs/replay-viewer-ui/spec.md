## ADDED Requirements

### Requirement: Three-pane layout

The UI SHALL render a three-pane layout:
- **Left pane (Timeline)**: chronological list of events with virtual scrolling
- **Middle pane (main view)**: switchable between Action Flow (default) and Token Statistics
- **Right pane (Detail Panel)**: full detail of the currently selected event

The panes SHALL be resizable via drag handles.

#### Scenario: Default layout
- **WHEN** the viewer loads a session
- **THEN** the three panes SHALL be visible with Timeline on the left, Action Flow in the middle, Detail Panel on the right
- **AND** pane proportions SHALL default to 25%/50%/25%

#### Scenario: Pane resize
- **WHEN** the user drags the handle between Timeline and the middle pane to the right
- **THEN** the Timeline pane SHALL widen and the middle pane SHALL narrow accordingly

### Requirement: Timeline event rendering

The Timeline SHALL render one row per event. Each row SHALL display:
- Event timestamp (relative to session start, e.g., "+12.3s")
- Event type icon (distinct per core type)
- One-line summary derived from type and payload (e.g., read_file → "Read /src/app.ts")

Nested events (parent_event_id set) SHALL be indented and their subtrees SHALL be collapsed by default, showing "+N nested events". Clicking a collapsed subtree SHALL expand it.

#### Scenario: read_file row
- **WHEN** a read_file event with payload `{ path: "/src/app.ts" }` is rendered
- **THEN** the row SHALL show the file icon and summary "Read /src/app.ts"

#### Scenario: Nested subtree collapsed
- **WHEN** an event has 5 nested child events
- **THEN** the Timeline SHALL show the parent event row
- **AND** SHALL show "+5 nested events" below it
- **AND** SHALL NOT render the children until expanded

#### Scenario: Virtual scrolling
- **WHEN** a session has 5000 events
- **THEN** the Timeline SHALL render only the visible rows plus a small overscan
- **AND** scrolling SHALL be smooth without full re-render

### Requirement: Action Flow middle view

The Action Flow view SHALL render the sequence of actions (from the actions array) as a vertical flow. Each action card SHALL display:
- Action type (e.g., "debug", "implement")
- Event count
- Time span (first to last event timestamp)
- Clicking an action SHALL seek the playback to the action's first event

#### Scenario: Action card display
- **WHEN** an action of type "debug" with 8 events is rendered
- **THEN** the card SHALL show "debug", "8 events", and the time span
- **AND** clicking it SHALL seek playback to the first event

#### Scenario: Session with no actions
- **WHEN** a session has an empty actions array
- **THEN** the Action Flow view SHALL show a placeholder "No actions recorded (events may be grouped post-hoc by analysis)"

### Requirement: Token statistics middle view

The Token Statistics view SHALL display aggregated token usage from the session's token summary:
- Total input tokens
- Total output tokens
- Total cache_read tokens
- Total cache_write tokens
- Total cost (USD)
- A simple bar chart breaking down tokens by llm_call event (optional, stretch)

#### Scenario: Token summary display
- **WHEN** the Token Statistics view is shown for a session with token data
- **THEN** the view SHALL display the five totals
- **AND** cost SHALL be formatted as USD currency

#### Scenario: Session with no llm_call events
- **WHEN** the Token Statistics view is shown for a session with zero llm_call events
- **THEN** all totals SHALL display as 0
- **AND** a note SHALL indicate "No LLM calls in this session"

### Requirement: Detail Panel content

The Detail Panel SHALL display the full detail of the currently selected (current playback position) event:
- All envelope fields (id, timestamp, type, outcome, parent_event_id, action_id, decision_id)
- Full payload (pretty-printed JSON)
- Tokens (if present)
- For edit_file events: rendered diff with highlighted additions/deletions
- For nested events: a link to jump to the parent event

#### Scenario: edit_file detail with diff
- **WHEN** an edit_file event is selected
- **THEN** the Detail Panel SHALL render the diff with added lines highlighted green and removed lines highlighted red

#### Scenario: llm_call detail with tokens
- **WHEN** an llm_call event is selected
- **THEN** the Detail Panel SHALL show the tokens object (input, output, cache_read, cache_write, cost_usd)

#### Scenario: Parent event link
- **WHEN** a nested event with parent_event_id "evt_0001" is selected
- **THEN** the Detail Panel SHALL show a clickable link "Jump to parent (evt_0001)"
- **AND** clicking it SHALL seek playback to evt_0001

### Requirement: Playback control bar

The UI SHALL render a playback control bar (above or below the three panes) with:
- Play/Pause toggle button
- Step backward / Step forward buttons
- Speed selector (0.5x, 1x, 2x, 5x)
- Current position indicator (event index / total, e.g., "42 / 500")
- Progress bar showing playback position; clicking the bar seeks

#### Scenario: Control bar reflects state
- **WHEN** playback is at event 42 of 500 and playing at 2x speed
- **THEN** the control bar SHALL show "42 / 500", the Play/Pause button SHALL show "Pause", and the speed selector SHALL show "2x"

#### Scenario: Progress bar seek
- **WHEN** the user clicks at 75% of the progress bar for a 500-event session
- **THEN** playback SHALL seek to event 375
