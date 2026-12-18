import { Effect } from "effect"
import { SqlClient } from "effect/sql"

// Rename the grouping concept from run to sweep.
export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  yield* sql`DROP INDEX idx_jobs_run_id`
  yield* sql`ALTER TABLE jobs RENAME COLUMN run_id TO sweep_id`
  yield* sql`CREATE INDEX idx_jobs_sweep_id ON jobs (sweep_id)`
})
