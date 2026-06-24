## ADDED Requirements

### Requirement: Session loading

The replay engine SHALL load a session by id via the backend API, fetching all events, actions, decisions, and token summary. The engine SHALL build an in-memory index of events by id and a chronological event array for playback.

#### Scenario: Session loaded successfully
- **WHEN** the engine loads session "s1"
- **THEN** the engine SHALL fetch events, actions, decisions, and token summary from the backend
- **AND** SHALL build an event-by-id map and a timestamp-ordered event array
- **AND** SHALL emit a "loaded" event to subscribers

#### Scenario: Session not found
- **WHEN** the engine loads a non-existent session id
- **THEN** the engine SHALL emit an "error" event with a not-found message
- **AND** SHALL NOT enter playback state

### Requirement: Playback controls

The engine SHALL support the following playback controls:
- **Play**: begin advancing the current event index at the configured speed
- **Pause**: stop advancing the index
- **Seek**: jump to a specific event index or event id
- **Step forward/backward**: advance or rewind by one event
- **Speed control**: set playback speed (0.5x, 1x, 2x, 5x)

#### Scenario: Play then pause
- **WHEN** the user presses Play, then Pause after 3 events have advanced
- **THEN** the engine SHALL stop at the 4th event (current index)
- **AND** SHALL emit a "position-changed" event with the current index

#### Scenario: Seek to event id
- **WHEN** the user seeks to event id "evt_0042"
- **THEN** the engine SHALL set the current index to the index of evt_0042
- **AND** SHALL emit a "position-changed" event

#### Scenario: Speed change
- **WHEN** the user sets speed to 5x during playback
- **THEN** the engine SHALL advance the index 5x faster than the 1x baseline

### Requirement: Playback position state

The engine SHALL maintain and expose the current playback position (event index and current event object). Subscribers SHALL be notified on every position change.

#### Scenario: Position query
- **WHEN** a subscriber queries the current position
- **THEN** the engine SHALL return the current event index and the current event object

#### Scenario: Position change notification
- **WHEN** the playback advances from event 5 to event 6
- **THEN** the engine SHALL emit a "position-changed" event with index 6 and the event 6 object

### Requirement: Playback completion

The engine SHALL emit a "completed" event when playback reaches the last event. The engine SHALL NOT auto-loop unless explicitly configured.

#### Scenario: Playback reaches end
- **WHEN** playback advances past the last event index
- **THEN** the engine SHALL emit a "completed" event
- **AND** SHALL set playback state to "stopped"
- **AND** SHALL position at the last event
