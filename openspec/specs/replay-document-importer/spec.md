# replay-document-importer Specification

## Purpose
TBD - created by archiving change replay-storage-sqlite. Update Purpose after archive.
## Requirements
### Requirement: Document import with schema validation

The importer SHALL validate each `agent-replay.json` document against `schemas/agent-replay.schema.json` before importing. Documents failing validation SHALL be rejected with all errors reported; no partial import SHALL occur.

#### Scenario: Valid document imported
- **WHEN** a document passes schema validation
- **THEN** the importer SHALL insert the session, events, actions, and decisions into the database within a single transaction

#### Scenario: Invalid document rejected
- **WHEN** a document fails schema validation
- **THEN** the importer SHALL NOT modify the database
- **AND** SHALL report all validation errors to the caller

### Requirement: Idempotent import via document hash

The importer SHALL compute a SHA-256 hash of the document's canonical JSON form. Before importing, the importer SHALL check if a session with the same `session.id` exists:
- If no existing session → import
- If existing session with same `document_hash` → skip (idempotent, no-op)
- If existing session with different `document_hash` → reject with a hash-mismatch error

#### Scenario: First import
- **WHEN** a document with session.id "s1" is imported and no session "s1" exists
- **THEN** the importer SHALL insert the session and all events

#### Scenario: Duplicate import skipped
- **WHEN** the same document is imported again
- **THEN** the importer SHALL detect the matching document_hash
- **AND** SHALL skip without modifying the database
- **AND** SHALL report a no-op result to the caller

#### Scenario: Conflicting content rejected
- **WHEN** a document with session.id "s1" but different content is imported
- **THEN** the importer SHALL reject with a hash-mismatch error
- **AND** SHALL NOT modify the existing session

### Requirement: Transactional import

The importer SHALL perform all inserts for a single document within one SQLite transaction. If any insert fails (e.g., foreign key violation, unique constraint), the entire import SHALL roll back, leaving the database unchanged.

#### Scenario: Partial failure rolls back
- **WHEN** an event insert fails midway through a document import
- **THEN** the transaction SHALL roll back
- **AND** no session, events, actions, or decisions from that document SHALL persist

### Requirement: Payload extraction during import

During event row insertion, the importer SHALL extract index columns from the payload per the payload-dual-storage requirement:
- For read_file/edit_file → set payload_path from payload.path
- For run_test → set payload_command from payload.command
- For open_browser → set payload_url from payload.url
- For call_api → set payload_url from payload.endpoint
- For other types → leave extracted columns null

#### Scenario: Extraction populates index columns
- **WHEN** an edit_file event with payload `{ path: "/a.ts", diff: "..." }` is imported
- **THEN** the event row SHALL have payload_path = "/a.ts"
- **AND** payload_json SHALL contain the full payload

### Requirement: Batch file import

The importer SHALL support importing multiple `agent-replay.json` files in a single invocation. Each file SHALL be imported independently; a failure in one file SHALL NOT prevent subsequent files from being attempted. A summary of successes and failures SHALL be reported.

#### Scenario: Batch with one invalid file
- **WHEN** a batch import receives 3 files and the second fails validation
- **THEN** file 1 SHALL be imported successfully
- **AND** file 2 SHALL be rejected with errors
- **AND** file 3 SHALL be imported successfully
- **AND** the summary SHALL report 2 successes and 1 failure

