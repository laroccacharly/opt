import { Effect } from "effect"
import { SqlClient } from "effect/sql"

// Whether the worker saved the solution file, and how long that took.
export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  yield* sql`ALTER TABLE jobs ADD COLUMN solution_saved INTEGER`
  yield* sql`ALTER TABLE jobs ADD COLUMN solution_save_sec REAL`
})
