import { Effect } from "effect"
import { SqlClient } from "effect/sql"

// A job reads named data sources instead of parent sweeps: their refs by name, as a JSON object.
// Existing references are not carried over; their jobs rerun under new input hashes.
export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  yield* sql`ALTER TABLE jobs DROP COLUMN parent_refs`
  yield* sql`ALTER TABLE jobs ADD COLUMN source_refs TEXT`
})
