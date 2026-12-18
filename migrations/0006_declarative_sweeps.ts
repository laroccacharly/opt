import { Effect } from "effect"
import { SqlClient } from "effect/sql"

// Declarative sweeps metadata and per-sweep deterministic input hashes.
export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  yield* sql`
    CREATE TABLE sweeps (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )
  `
  yield* sql`ALTER TABLE jobs ADD COLUMN input_hash TEXT`
  yield* sql`CREATE UNIQUE INDEX idx_jobs_sweep_input_hash ON jobs (sweep_id, input_hash)`
})
