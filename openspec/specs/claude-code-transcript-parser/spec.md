# claude-code-transcript-parser Specification

## Purpose
TBD - created by archiving change claude-code-event-collector. Update Purpose after archive.
## Requirements
### Requirement: Transcript file discovery

The adapter SHALL locate the current session's transcript file(s) via Claude Code's documented transcript path. The parser SHALL gracefully handle missing transcript files by emitting a warning and continuing with Hook-only data.

#### Scenario: Transcript found
- **WHEN** a transcript file exists for the current session
- **THEN** the parser SHALL read and parse it to extract LLM call data and dialogue history

#### Scenario: Transcript missing
- **WHEN** no transcript file is found
- **THEN** the adapter SHALL emit a warning to stderr
- **AND** SHALL continue producing the document from Hook data only

### Requirement: LLM call token extraction

The parser SHALL extract token usage data from transcript LLM response entries. For each LLM call, the parser SHALL populate the corresponding event's `tokens` field with `input`, `output`, and (when available) `cache_read`, `cache_write`, `cost_usd`.

#### Scenario: LLM call with full token data
- **WHEN** a transcript entry contains input tokens, output tokens, cache stats, and cost
- **THEN** the parser SHALL populate all five `tokens` fields on the matching `llm_call` event

#### Scenario: LLM call with partial token data
- **WHEN** a transcript entry contains only input and output tokens
- **THEN** the parser SHALL set `tokens.input` and `tokens.output`
- **AND** SHALL omit `cache_read`, `cache_write`, `cost_usd`

### Requirement: Goal extraction from initial prompt

The parser SHALL extract the session `goal` from the first user message in the transcript. The goal SHALL be truncated to 500 characters if longer.

#### Scenario: Goal extracted
- **WHEN** the transcript's first user message is "Implement issue #123: add login page"
- **THEN** the session `goal` SHALL be set to that text (or truncated prefix if >500 chars)

#### Scenario: Empty transcript
- **WHEN** the transcript contains no user messages
- **THEN** the `goal` field SHALL be omitted

### Requirement: Transcript format resilience

The parser SHALL tolerate unknown fields and structural variations in transcript files. Unknown fields SHALL be ignored rather than causing parse failures.

#### Scenario: Unknown field in transcript
- **WHEN** a transcript entry contains a field not recognized by the parser
- **THEN** the parser SHALL skip that field
- **AND** SHALL continue parsing the rest of the entry

#### Scenario: Malformed transcript entry
- **WHEN** a transcript entry is not valid JSON
- **THEN** the parser SHALL log a warning with the entry's line number
- **AND** SHALL skip the entry and continue

