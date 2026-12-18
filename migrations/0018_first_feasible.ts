import { Effect } from "effect"
import { SqlClient } from "effect/sql"

// HiGHS options a first-feasible run tunes: the improving-solution limit and the heuristic effort.
export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  yield* sql`ALTER TABLE jobs ADD COLUMN max_improving_sols INTEGER`
  yield* sql`ALTER TABLE jobs ADD COLUMN mip_heuristic_effort REAL`
})
