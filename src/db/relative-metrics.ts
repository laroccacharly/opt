import { Array, Effect, Option, Schema, Struct } from "effect"
import { SqlClient, type SqlError } from "effect/sql"

import { JobRow } from "#shared/job"
import type { RelativeMetricsRefresh } from "#shared/metrics"

import { type RelativeMetricsUpdate, relativeMetricsUpdates } from "../metrics/primal-gap.ts"

type DbError = SqlError.SqlError | Schema.SchemaError

const InstanceJobRow = JobRow.mapFields(
  Struct.pick([
    "id",
    "instance",
    "status",
    "relax",
    "hasSolution",
    "objectiveValue",
    "objectiveSense",
    "bestKnownObjective",
    "primalGap",
  ]),
)

const decodeInstanceJobRows = Schema.decodeUnknownEffect(Schema.Array(InstanceJobRow))

const instanceScope = (sql: SqlClient.SqlClient, instances: ReadonlyArray<string> | "all") => {
  if (instances === "all") {
    return sql`instance IS NOT NULL`
  }
  return sql.in("instance", instances)
}

// Every job of the given instances, or of all instances.
const listInstanceJobs = Effect.fn("db.relativeMetrics.listInstanceJobs")(function* (
  instances: ReadonlyArray<string> | "all",
): Effect.fn.Return<ReadonlyArray<typeof InstanceJobRow.Type>, DbError, SqlClient.SqlClient> {
  const sql = yield* SqlClient.SqlClient
  const scope = instanceScope(sql, instances)
  const rows = yield* sql`
    SELECT id, instance, status, relax, has_solution AS hasSolution,
      objective_value AS objectiveValue, objective_sense AS objectiveSense,
      best_known_objective AS bestKnownObjective, primal_gap AS primalGap
    FROM jobs WHERE ${scope}
  `
  return yield* decodeInstanceJobRows(rows)
})

const writeUpdate = (update: RelativeMetricsUpdate) =>
  SqlClient.SqlClient.use(
    (sql) => sql`
      UPDATE jobs SET best_known_objective = ${Option.getOrNull(update.bestKnownObjective)}, primal_gap = ${Option.getOrNull(update.primalGap)}
      WHERE id = ${update.id}
    `,
  )

const toRefresh = (updates: ReadonlyArray<RelativeMetricsUpdate>, instances: number): RelativeMetricsRefresh => ({
  instances,
  jobs: updates.length,
})

// Recomputes the best known objective and the primal gap of every job on these instances and writes
// the ones that moved, in one
// transaction, so a reader never sees an instance half updated.
export const refreshRelativeMetrics = Effect.fn("db.relativeMetrics.refreshRelativeMetrics")(function* (
  instances: ReadonlyArray<string> | "all",
): Effect.fn.Return<RelativeMetricsRefresh, DbError, SqlClient.SqlClient> {
  const sql = yield* SqlClient.SqlClient
  return yield* sql.withTransaction(
    Effect.gen(function* () {
      const jobs = yield* listInstanceJobs(instances)
      const updates = relativeMetricsUpdates(jobs)
      yield* Effect.forEach(updates, writeUpdate, { concurrency: 1, discard: true })
      return toRefresh(updates, Array.dedupe(Array.getSomes(Array.map(jobs, (job) => job.instance))).length)
    }),
  )
})
