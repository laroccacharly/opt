import { Effect } from "effect"
import { SqlClient } from "effect/sql"

// Replaced the single parent ref with a JSON array of refs; 0019 replaces that in turn.
export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  yield* sql`ALTER TABLE jobs ADD COLUMN parent_refs TEXT`
  yield* sql`DROP INDEX idx_jobs_parent_ref`
  yield* sql`ALTER TABLE jobs DROP COLUMN parent_ref`
})
