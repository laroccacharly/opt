import { Effect } from "effect"
import { SqlClient } from "effect/sql"

// Whether a job writes its solution file, now a parameter like the others.
export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  yield* sql`ALTER TABLE jobs ADD COLUMN write_solution INTEGER`
})
