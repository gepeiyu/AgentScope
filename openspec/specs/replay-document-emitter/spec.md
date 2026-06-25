# replay-document-emitter Specification

## Purpose
TBD - created by archiving change claude-code-event-collector. Update Purpose after archive.
## Requirements
### Requirement: Document assembly

The emitter SHALL assemble a complete `agent-replay.json` document from the accumulated session data, including `schema_version: "0.1.0"`, `session`, `events`, and (when populated) `actions` and `decisions` arrays. The document SHALL be valid against `schemas/agent-replay.schema.json` from `agent-replay-data-standard`.

#### Scenario: Complete document emitted
- **WHEN** the Stop hook fires and the session has accumulated events
- **THEN** the emitter SHALL produce a JSON document with all required top-level fields
- **AND** the document SHALL pass validation against the v0.1.0 schema

#### Scenario: Empty session
- **WHEN** the Stop hook fires but no events were captured
- **THEN** the emitter SHALL produce a document with an empty `events` array
- **AND** SHALL be invalid per schema (events minimum 1) — the emitter SHALL log a warning and skip output

### Requirement: Schema validation before write

The emitter SHALL validate the assembled document against `schemas/agent-replay.schema.json` before writing to disk. If validation fails, the emitter SHALL NOT write the document and SHALL report all validation errors to stderr.

#### Scenario: Valid document written
- **WHEN** the assembled document passes schema validation
- **THEN** the emitter SHALL write the document to the configured output path as pretty-printed JSON

#### Scenario: Invalid document rejected
- **WHEN** the assembled document fails validation (e.g., orphan action_id)
- **THEN** the emitter SHALL NOT write the file
- **AND** SHALL print all validation errors to stderr
- **AND** SHALL exit with non-zero status

### Requirement: Output path configuration

The emitter SHALL write to a configurable output path, defaulting to `./replay-sessions/<session-id>.agent-replay.json`. The path SHALL be creatable if the parent directory does not exist.

#### Scenario: Default output path
- **WHEN** no output path is configured
- **THEN** the emitter SHALL write to `./replay-sessions/<session-id>.agent-replay.json`
- **AND** SHALL create the `replay-sessions` directory if missing

#### Scenario: Custom output path
- **WHEN** an output path is configured via environment variable or hook config
- **THEN** the emitter SHALL write to that path
- **AND** SHALL create parent directories as needed

### Requirement: Session metadata finalization

The emitter SHALL finalize session metadata at emission time:
- `ended_at` set to Stop hook timestamp
- `id` set to a generated session UUID or Claude Code session identifier
- `agent`, `agent_version`, `model` populated from accumulated data
- `goal` populated from transcript (if parsed) or omitted

#### Scenario: Full session metadata
- **WHEN** the session has Hook and Transcript data
- **THEN** the emitter SHALL populate all session fields including `goal`

#### Scenario: Hook-only session
- **WHEN** no transcript was available
- **THEN** the emitter SHALL omit `goal`
- **AND** SHALL still populate `agent`, `agent_version`, `model`, `started_at`, `ended_at`

