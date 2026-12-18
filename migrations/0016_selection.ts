import { Effect } from "effect"
import { SqlClient } from "effect/sql"

// How relax-and-fix picks the columns it fixes: random when unset, or ranked by the LP.
export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  yield* sql`ALTER TABLE jobs ADD COLUMN selection TEXT`
})
