import { Effect } from "effect"
import { SqlClient } from "effect/sql"

// Reference to the parent job a dependent sweep job reads from.
export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  yield* sql`ALTER TABLE jobs ADD COLUMN parent_ref TEXT`
  yield* sql`CREATE INDEX idx_jobs_parent_ref ON jobs (parent_ref)`
})
