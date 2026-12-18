import { Effect } from "effect"
import { SqlClient } from "effect/sql"

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  yield* sql`ALTER TABLE jobs ADD COLUMN run_id TEXT`
  yield* sql`ALTER TABLE jobs ADD COLUMN started_at TEXT`
  yield* sql`ALTER TABLE jobs ADD COLUMN completed_at TEXT`
  yield* sql`ALTER TABLE jobs ADD COLUMN status TEXT`
  yield* sql`ALTER TABLE jobs ADD COLUMN has_solution INTEGER`
  yield* sql`ALTER TABLE jobs ADD COLUMN dual_bound REAL`
  yield* sql`ALTER TABLE jobs ADD COLUMN mip_gap REAL`
  yield* sql`ALTER TABLE jobs ADD COLUMN load_time_sec REAL`
  yield* sql`ALTER TABLE jobs ADD COLUMN runtime_sec REAL`
  yield* sql`ALTER TABLE jobs ADD COLUMN mip_node_count INTEGER`
  yield* sql`CREATE INDEX idx_jobs_run_id ON jobs (run_id)`
})
