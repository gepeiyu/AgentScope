# 负面用例索引

每个 fixture 文件是一个故意违规的 `agent-replay.json` 文档。`test/negative-cases.test.ts` 遍历本目录，对每个文件断言 `validateDocument` 返回非空错误且错误码匹配预期。

| 文件 | 对应 spec scenario | 预期错误码 |
|------|---------------------|------------|
| `duplicate-event-id.json` | agent-replay-schema: Event identifier scoping → Duplicate IDs within a session | `DUPLICATE_EVENT_ID` |
| `orphan-action-id.json` | replay-aggregation-model: Aggregation reference integrity → Orphan action_id hint | `ORPHAN_ACTION_ID` |
| `orphan-decision-id.json` | replay-aggregation-model: Aggregation reference integrity | `ORPHAN_DECISION_ID` |
| `orphan-parent-event-id.json` | replay-aggregation-model: Aggregation reference integrity | `ORPHAN_PARENT_EVENT_ID` |
| `orphan-event-id-in-action.json` | replay-aggregation-model: Action aggregation structure | `ORPHAN_EVENT_ID_IN_ACTION` |
| `circular-parent.json` | replay-aggregation-model: Aggregation reference integrity → Circular parent chain | `CIRCULAR_PARENT` |
| `llm-call-missing-tokens.json` | replay-event-types: Token accounting → llm_call missing tokens | `LLM_CALL_MISSING_TOKENS` |
| `non-llm-call-with-tokens.json` | replay-event-types: Token accounting → Non-llm_call carrying tokens | `NON_LLM_CALL_WITH_TOKENS` |
| `malformed-ext-type.json` | replay-event-types: Extension event types → Malformed extension type | `SCHEMA_VIOLATION`（oneOf 无匹配） |
| `unknown-core-type.json` | replay-event-types: Core event type enumeration → Unknown core type | `SCHEMA_VIOLATION`（oneOf 无匹配） |
| `missing-required-payload-field.json` | replay-event-types: Core payload schemas → read_file payload validation | `SCHEMA_VIOLATION`（required path 缺失） |

新增 spec scenario 时，同步在此表与目录中增补 fixture，防止用例与 spec 漂移。
