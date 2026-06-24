## ADDED Requirements

### Requirement: HTTP API endpoints

The backend SHALL expose the following REST endpoints, each delegating to the #3 query API:
- `GET /api/sessions` → listSessions()
- `GET /api/sessions/:sessionId/events` → getSessionEvents(sessionId)
- `GET /api/sessions/:sessionId/tokens` → getSessionTokenSummary(sessionId)
- `GET /api/sessions/:sessionId/events/subtree/:eventId` → getEventSubtree(sessionId, eventId)

Query parameters SHALL be supported for filtering:
- `?from=<iso>&to=<iso>` on /events → queryEventsByTimeRange
- `?type=<csv>` on /events → queryEventsByType
- `?outcome=<csv>` on /events → queryEventsByOutcome

#### Scenario: List sessions
- **WHEN** a client requests `GET /api/sessions`
- **THEN** the backend SHALL return a JSON array of session summaries
- **AND** each summary SHALL include id, agent, model, started_at, ended_at, goal, event_count

#### Scenario: Get session events
- **WHEN** a client requests `GET /api/sessions/s1/events`
- **THEN** the backend SHALL return a JSON array of events in timestamp order
- **AND** each event SHALL include the parsed payload and tokens

#### Scenario: Filter by type
- **WHEN** a client requests `GET /api/sessions/s1/events?type=read_file,edit_file`
- **THEN** the backend SHALL return only events of type read_file or edit_file

### Requirement: Static file serving

The backend SHALL serve the built frontend static files from a configured directory (default `./src/viewer/frontend/dist`) at the root path `/`. When a non-API route is requested, the backend SHALL serve `index.html` (SPA fallback).

#### Scenario: Serve frontend
- **WHEN** a client requests `GET /`
- **THEN** the backend SHALL serve the frontend index.html

#### Scenario: SPA fallback
- **WHEN** a client requests `GET /sessions/s1` (a frontend route, not an API route)
- **THEN** the backend SHALL serve index.html
- **AND** the frontend router SHALL handle the route client-side

### Requirement: Error handling

The backend SHALL return appropriate HTTP status codes:
- 200 for successful queries
- 404 for non-existent sessions or events
- 400 for malformed query parameters
- 500 for internal errors (with a generic error message, no stack traces)

#### Scenario: Non-existent session
- **WHEN** a client requests `GET /api/sessions/nonexistent/events`
- **THEN** the backend SHALL return 404 with a JSON error body `{ error: "session not found" }`

#### Scenario: Malformed timestamp
- **WHEN** a client requests `GET /api/sessions/s1/events?from=not-a-date`
- **THEN** the backend SHALL return 400 with a JSON error body describing the invalid parameter

### Requirement: Database path configuration

The backend SHALL read the database path from the `REPLAY_DB_PATH` environment variable, defaulting to `./replay-db/replay.db`. The backend SHALL initialize the storage layer on startup with this path.

#### Scenario: Default database path
- **WHEN** the backend starts without REPLAY_DB_PATH set
- **THEN** the backend SHALL open `./replay-db/replay.db`

#### Scenario: Custom database path
- **WHEN** the backend starts with `REPLAY_DB_PATH=/data/replay.db`
- **THEN** the backend SHALL open `/data/replay.db`
