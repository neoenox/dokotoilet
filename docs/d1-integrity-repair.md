# D1 community-facility JSON integrity repair runbook

This runbook is for a malformed `community_toilets.data_json` row detected by the API's integrity warning. It does not authorize production changes.

## Triage

1. Use the warning count from the API response and the structured log entry (facility ID and parse-error category only) to locate the affected row. Do not log or paste the JSON payload, user-generated content, or secrets.
2. Confirm the target database and environment. Do not assume a local, preview, or production D1 binding is interchangeable.
3. Preserve the original row and obtain an authorized D1 snapshot/backup before any correction. Export the affected row to a restricted evidence location and record the snapshot ID, timestamp, and facility ID; do not commit the payload.
4. Verify the row's `facility_id` and metadata columns against a trusted source or an approved migration/import record. Treat the JSON as untrusted and never reconstruct user content from logs.

## Recovery

1. Reproduce the parse failure in an isolated/staging database using a copy of the affected row with user content redacted.
2. Prefer restoration from a verified backup or re-import from the authoritative source over hand-editing the JSON.
3. If a repair is necessary, prepare the exact SQL/update in staging first, review the before/after schema and JSON structure, and verify that the facility ID and metadata columns remain consistent. Preserve the original row in the backup; do not delete it as part of automatic repair.
4. Run the API integrity query/route and confirm the warning count decreases, the repaired row is returned, and unrelated valid rows and reviews remain unchanged.
5. Production correction requires a separate authorized operator, a rollback plan, and explicit approval. No production D1 query, update, or deployment is performed by this PR.

## Privacy and evidence

- Keep raw facility JSON, coordinates, names, review content, tokens, and secrets out of GitHub issues, PRs, CI logs, and artifacts.
- Record only the environment, backup/snapshot reference, facility ID (in restricted operational notes), parse category, verification result, and operator/time.
- If restoration fails, stop and escalate; do not retry destructive SQL or auto-delete the row.
