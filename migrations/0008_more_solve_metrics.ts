import { Effect } from "effect"
import { SqlClient } from "effect/sql"

// The rest of what the native solver reports.
export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  yield* sql`ALTER TABLE jobs ADD COLUMN optimal INTEGER`
  yield* sql`ALTER TABLE jobs ADD COLUMN lp_lower_bound REAL`
  yield* sql`ALTER TABLE jobs ADD COLUMN build_time_sec REAL`
  yield* sql`ALTER TABLE jobs ADD COLUMN lp_time_sec REAL`
  yield* sql`ALTER TABLE jobs ADD COLUMN num_zero INTEGER`
  yield* sql`ALTER TABLE jobs ADD COLUMN num_fixed INTEGER`
})
