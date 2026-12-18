import { Effect } from "effect"
import { SqlClient } from "effect/sql"

// The time spent in the heuristic's presolve hook. Build time goes: a CSC model's pass now
// counts as its load.
export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  yield* sql`ALTER TABLE jobs ADD COLUMN presolve_time_sec REAL`
  yield* sql`ALTER TABLE jobs DROP COLUMN build_time_sec`
})
