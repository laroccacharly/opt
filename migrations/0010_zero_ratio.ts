import { Effect } from "effect"
import { SqlClient } from "effect/sql"

// The share of a solution's variables that are zero.
export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  yield* sql`ALTER TABLE jobs ADD COLUMN zero_ratio REAL`
})
