import { Effect } from "effect"
import { SqlClient } from "effect/sql"

// The relax-and-fix heuristic and its fixing ratio and seed.
export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  yield* sql`ALTER TABLE jobs ADD COLUMN heuristic TEXT`
  yield* sql`ALTER TABLE jobs ADD COLUMN fixing_ratio REAL`
  yield* sql`ALTER TABLE jobs ADD COLUMN seed INTEGER`
})
