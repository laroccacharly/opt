import { Effect } from "effect"
import { SqlClient } from "effect/sql"

// The model's objective sense, and the primal gap against the best objective found on the instance.
export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  yield* sql`ALTER TABLE jobs ADD COLUMN objective_sense TEXT`
  yield* sql`ALTER TABLE jobs ADD COLUMN best_known_objective REAL`
  yield* sql`ALTER TABLE jobs ADD COLUMN primal_gap REAL`
})
