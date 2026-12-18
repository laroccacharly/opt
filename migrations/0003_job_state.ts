import { Effect } from "effect"
import { SqlClient } from "effect/sql"

// `status` now names the job's state; HiGHS's outcome moves to `solve_status`.
export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  yield* sql`ALTER TABLE jobs RENAME COLUMN status TO solve_status`
  yield* sql`ALTER TABLE jobs ADD COLUMN status TEXT NOT NULL DEFAULT 'queued'`
  yield* sql`ALTER TABLE jobs ADD COLUMN instance TEXT`
  yield* sql`ALTER TABLE jobs ADD COLUMN threads INTEGER`
  yield* sql`ALTER TABLE jobs ADD COLUMN time_limit_sec REAL`
  yield* sql`ALTER TABLE jobs ADD COLUMN job_time_limit_sec REAL`
  yield* sql`
    UPDATE jobs SET status = CASE
      WHEN error = 'Job cancelled' THEN 'cancelled'
      WHEN error IS NOT NULL THEN 'failed'
      WHEN completed_at IS NOT NULL THEN 'done'
      WHEN started_at IS NOT NULL THEN 'running'
      ELSE 'queued'
    END
  `
  // Benchmark refs are `<runId>/<instance>`.
  yield* sql`
    UPDATE jobs SET instance = substr(ref, length(run_id) + 2)
    WHERE run_id IS NOT NULL AND substr(ref, 1, length(run_id) + 1) = run_id || '/'
  `
  yield* sql`UPDATE jobs SET instance = ref WHERE instance IS NULL`
  yield* sql`CREATE INDEX idx_jobs_status ON jobs (status)`
  yield* sql`CREATE INDEX idx_jobs_instance ON jobs (instance)`
})
