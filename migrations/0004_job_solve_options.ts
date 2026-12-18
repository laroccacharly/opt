import { Effect } from "effect"
import { SqlClient } from "effect/sql"

// The remaining solve options, so a relaxed or gap-limited run is told apart from a plain one.
export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  yield* sql`ALTER TABLE jobs ADD COLUMN mip_rel_gap REAL`
  yield* sql`ALTER TABLE jobs ADD COLUMN relax INTEGER`
})
