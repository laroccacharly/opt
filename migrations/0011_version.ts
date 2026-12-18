import { Effect } from "effect"
import { SqlClient } from "effect/sql"

// A free-form version a job is tagged with, to change its input hash.
export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  yield* sql`ALTER TABLE jobs ADD COLUMN version TEXT`
})
