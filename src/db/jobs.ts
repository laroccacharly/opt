import { Array, Effect, Match, Option, Schema } from "effect"
import { SqlClient, type SqlError, SqlSchema } from "effect/sql"

import {
  type Job,
  JobRow,
  type DecodedJobRequest,
  type JobFilter,
  JobSourceRefs,
  type JobList,
  type SortColumn,
} from "#shared/job"
import { JobStatus, StatusCounts } from "#shared/job-status"
import { type JobScope, SweepSummary } from "#shared/sweep"
import { JobNotFoundError } from "#shared/errors"
import { type WorkerMetrics, emptyMetrics } from "#shared/metrics"
import { CANCELLED_ERROR, ORPHANED_ERROR } from "../errors.ts"
import { JOB_SELECT_COLUMNS, type JobFields, columnName, jobColumnValues, parameterFields } from "./columns.ts"

type DbError = SqlError.SqlError | Schema.SchemaError

const STATUS_COUNT_COLUMNS = `
  COALESCE(SUM(status = 'queued'), 0) AS queued,
  COALESCE(SUM(status = 'running'), 0) AS running,
  COALESCE(SUM(status = 'done'), 0) AS done,
  COALESCE(SUM(status = 'failed'), 0) AS failed,
  COALESCE(SUM(status = 'cancelled'), 0) AS cancelled
`

const SWEEP_SUMMARY_COLUMNS = `
  jobs.sweep_id AS sweepId,
  COALESCE(sweeps.name, jobs.sweep_id) AS name,
  COUNT(*) AS total,
  MIN(jobs.started_at) AS startedAt,
  MAX(jobs.completed_at) AS completedAt,
  COALESCE(SUM(jobs.status = 'queued'), 0) AS queued,
  COALESCE(SUM(jobs.status = 'running'), 0) AS running,
  COALESCE(SUM(jobs.status = 'done'), 0) AS done,
  COALESCE(SUM(jobs.status = 'failed'), 0) AS failed,
  COALESCE(SUM(jobs.status = 'cancelled'), 0) AS cancelled
`

const EMPTY_COUNTS: StatusCounts = {
  queued: 0,
  running: 0,
  done: 0,
  failed: 0,
  cancelled: 0,
}

const decodeJobRow = Schema.decodeUnknownEffect(JobRow)
const decodeJobRows = Schema.decodeUnknownEffect(Schema.Array(JobRow))
const decodeStatusCounts = Schema.decodeUnknownEffect(StatusCounts)

const SweepRow = Schema.Struct({
  sweepId: Schema.String,
  name: Schema.String,
  total: Schema.Int,
  startedAt: Schema.OptionFromNullOr(Schema.String),
  completedAt: Schema.OptionFromNullOr(Schema.String),
  ...StatusCounts.fields,
})

export const SweepJobStateRow = Schema.Struct({
  id: Schema.Int,
  ref: Schema.String,
  inputHash: Schema.OptionFromNullOr(Schema.String),
  status: JobStatus,
})

export type SweepJobStateRow = typeof SweepJobStateRow.Type

export const SweepJobRow = Schema.Struct({
  ...SweepJobStateRow.fields,
  sweepId: Schema.String,
})

export type SweepJobRow = typeof SweepJobRow.Type

const decodeSweepRows = Schema.decodeUnknownEffect(Schema.Array(SweepRow))
const decodeSweepJobRows = Schema.decodeUnknownEffect(Schema.Array(SweepJobRow))
const decodeSweepJobStates = Schema.decodeUnknownEffect(Schema.Array(SweepJobStateRow))

const sweepLabel = (name: string, active: number) => {
  if (active === 0) {
    return name
  }
  return `${name} (${active} active)`
}

const finishedAtOf = (completedAt: Option.Option<string>, active: number): Option.Option<string> => {
  if (active > 0) {
    return Option.none()
  }
  return completedAt
}

const toSweepSummary = (row: typeof SweepRow.Type): SweepSummary => {
  const active = row.queued + row.running
  return {
    sweepId: row.sweepId,
    name: row.name,
    label: sweepLabel(row.name, active),
    total: row.total,
    active,
    startedAt: row.startedAt,
    completedAt: row.completedAt,
    finishedAt: finishedAtOf(row.completedAt, active),
    counts: {
      queued: row.queued,
      running: row.running,
      done: row.done,
      failed: row.failed,
      cancelled: row.cancelled,
    },
  }
}

const sortDirection = (descending: boolean) => {
  if (descending) {
    return "DESC"
  }
  return "ASC"
}

// Empty values stay at the bottom whichever way the column sorts; ties break newest first.
const orderByClause = (sort: SortColumn, descending: boolean): string => {
  const column = columnName(sort)
  const direction = sortDirection(descending)
  if (sort === "id") {
    return `id ${direction}`
  }
  return `${column} ${direction} NULLS LAST, id DESC`
}

const updateJob = (
  ref: string,
  fields: JobFields,
): Effect.Effect<void, SqlError.SqlError, SqlClient.SqlClient> =>
  SqlClient.SqlClient.use((sql) => sql`UPDATE jobs SET ${sql.update(jobColumnValues(fields))} WHERE ref = ${ref}`)

const encodeSourceRefs = Schema.encodeSync(Schema.fromJsonString(JobSourceRefs))

// The JSON object the `source_refs` column holds; none without a source.
const sourceRefsValue = (request: DecodedJobRequest): Option.Option<string> =>
  Option.map(Option.fromUndefinedOr(request.sourceRefs), encodeSourceRefs)

const requestColumns = (ref: string, request: DecodedJobRequest, inputHash: Option.Option<string>) => ({
  input_hash: Option.getOrNull(inputHash),
  ...jobColumnValues({
    ref,
    sourceRefs: sourceRefsValue(request),
    sweepId: Option.fromUndefinedOr(request.sweepId),
    instance: Option.fromUndefinedOr(request.instance),
    status: "queued",
    ...parameterFields(request.parameters),
  }),
})

export const insertJob = Effect.fn("db.jobs.insertJob")(function* (
  ref: string,
  request: DecodedJobRequest,
  inputHash: Option.Option<string> = Option.none(),
): Effect.fn.Return<Job, DbError, SqlClient.SqlClient> {
  const sql = yield* SqlClient.SqlClient
  const columns = sql.literal(JOB_SELECT_COLUMNS)
  const rows = yield* sql`INSERT INTO jobs ${sql.insert(requestColumns(ref, request, inputHash))} RETURNING ${columns}`
  return yield* decodeJobRow(rows[0])
})

export const upsertSweep = Effect.fn("db.jobs.upsertSweep")(function* (
  id: string,
  name: string,
  updatedAt: string,
): Effect.fn.Return<void, SqlError.SqlError, SqlClient.SqlClient> {
  const sql = yield* SqlClient.SqlClient
  yield* sql`
    INSERT INTO sweeps (id, name, updated_at)
    VALUES (${id}, ${name}, ${updatedAt})
    ON CONFLICT(id) DO UPDATE SET
      name = excluded.name,
      updated_at = excluded.updated_at
  `
})

export const listSweepJobStates = Effect.fn("db.jobs.listSweepJobStates")(function* (
  sweepId: string,
): Effect.fn.Return<ReadonlyArray<SweepJobStateRow>, DbError, SqlClient.SqlClient> {
  const sql = yield* SqlClient.SqlClient
  const rows = yield* sql`
    SELECT id, ref, input_hash AS inputHash, status
    FROM jobs
    WHERE sweep_id = ${sweepId}
    ORDER BY id ASC
  `
  return yield* decodeSweepJobStates(rows)
})

export const listAllSweepJobs: Effect.Effect<ReadonlyArray<SweepJobRow>, DbError, SqlClient.SqlClient> =
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient
    const rows = yield* sql`
      SELECT id, ref, sweep_id AS sweepId, input_hash AS inputHash, status
      FROM jobs
      WHERE sweep_id IS NOT NULL
      ORDER BY id ASC
    `
    return yield* decodeSweepJobRows(rows)
  })

export const deleteJobs = Effect.fn("db.jobs.deleteJobs")(function* (
  ids: ReadonlyArray<number>,
): Effect.fn.Return<void, SqlError.SqlError, SqlClient.SqlClient> {
  if (ids.length === 0) {
    return
  }
  const sql = yield* SqlClient.SqlClient
  yield* sql`DELETE FROM jobs WHERE ${sql.in("id", ids)}`
})

export const deleteSweepsWithoutJobs: Effect.Effect<void, SqlError.SqlError, SqlClient.SqlClient> =
  SqlClient.SqlClient.use(
    (sql) => sql`DELETE FROM sweeps WHERE id NOT IN (SELECT sweep_id FROM jobs WHERE sweep_id IS NOT NULL)`,
  )

const QUEUED_VALUES = jobColumnValues({
  status: "queued",
  startedAt: Option.none(),
  completedAt: Option.none(),
  ...emptyMetrics,
  error: Option.none(),
})

const IdRow = Schema.Struct({ id: Schema.Int })

export const resetCancelledJob = Effect.fn("db.jobs.resetCancelledJob")(function* (
  id: number,
): Effect.fn.Return<Option.Option<number>, DbError, SqlClient.SqlClient> {
  const sql = yield* SqlClient.SqlClient
  const run = SqlSchema.findOneOption({
    Request: Schema.Int,
    Result: IdRow,
    execute: (jobId) => sql`
      UPDATE jobs
      SET ${sql.update(QUEUED_VALUES)}
      WHERE id = ${jobId} AND status = 'cancelled'
      RETURNING id
    `,
  })
  return yield* run(id).pipe(Effect.map(Option.map((row) => row.id)))
})

export const recordJobStarted = (ref: string, startedAt: string) =>
  updateJob(ref, { status: "running", startedAt: Option.some(startedAt) })

export const recordJobSuccess = (ref: string, metrics: WorkerMetrics, completedAt: string) =>
  updateJob(ref, { status: "done", completedAt: Option.some(completedAt), ...metrics, error: Option.none() })

export const recordJobError = (ref: string, error: string, completedAt: string) =>
  updateJob(ref, { status: "failed", completedAt: Option.some(completedAt), ...emptyMetrics, error: Option.some(error) })

export const recordJobCancelled = (ref: string, completedAt: string) =>
  updateJob(ref, {
    status: "cancelled",
    completedAt: Option.some(completedAt),
    ...emptyMetrics,
    error: Option.some(CANCELLED_ERROR),
  })

// The server owns the database, so jobs left queued or running belong to a server that is gone.
export const cancelOrphanedJobs = Effect.fn("db.jobs.cancelOrphanedJobs")(function* (
  completedAt: string,
): Effect.fn.Return<void, SqlError.SqlError, SqlClient.SqlClient> {
  const sql = yield* SqlClient.SqlClient
  yield* sql`
    UPDATE jobs
    SET status = 'cancelled', completed_at = ${completedAt}, error = ${ORPHANED_ERROR}
    WHERE status IN ('queued', 'running')
  `
})

export const getJobByRef = Effect.fn("db.jobs.getJobByRef")(function* (
  ref: string,
): Effect.fn.Return<Job, JobNotFoundError | DbError, SqlClient.SqlClient> {
  const sql = yield* SqlClient.SqlClient
  const columns = sql.literal(JOB_SELECT_COLUMNS)
  const rows = yield* sql`SELECT ${columns} FROM jobs WHERE ref = ${ref}`
  if (rows.length === 0) {
    return yield* new JobNotFoundError({ ref })
  }
  return yield* decodeJobRow(rows[0])
})

// The rows of the refs that exist, in no particular order.
export const listJobsByRefs = Effect.fn("db.jobs.listJobsByRefs")(function* (
  refs: ReadonlyArray<string>,
): Effect.fn.Return<ReadonlyArray<Job>, DbError, SqlClient.SqlClient> {
  if (refs.length === 0) {
    return []
  }
  const sql = yield* SqlClient.SqlClient
  const columns = sql.literal(JOB_SELECT_COLUMNS)
  const rows = yield* sql`SELECT ${columns} FROM jobs WHERE ${sql.in("ref", refs)}`
  return yield* decodeJobRows(rows)
})

// The jobs a list covers: one sweep, or every job when `sweepId` is none.
interface JobsInScope {
  readonly sweepId: Option.Option<string>
  readonly sweep: Option.Option<SweepSummary>
  readonly counts: StatusCounts
}

const LatestSweepRow = Schema.Struct({ sweepId: Schema.String })
const decodeLatestSweepRows = Schema.decodeUnknownEffect(Schema.Array(LatestSweepRow))

const findLatestSweepId: Effect.Effect<Option.Option<string>, DbError, SqlClient.SqlClient> =
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient
    const rows = yield* sql`
      SELECT sweep_id AS sweepId FROM jobs WHERE sweep_id IS NOT NULL ORDER BY id DESC LIMIT 1
    `
    const decoded = yield* decodeLatestSweepRows(rows)
    return Option.map(Option.fromUndefinedOr(decoded[0]), (row) => row.sweepId)
  })

const findSweep = Effect.fn("db.jobs.findSweep")(function* (
  sweepId: string,
): Effect.fn.Return<Option.Option<SweepSummary>, DbError, SqlClient.SqlClient> {
  const sql = yield* SqlClient.SqlClient
  const columns = sql.literal(SWEEP_SUMMARY_COLUMNS)
  const rows = yield* sql`
    SELECT ${columns}
    FROM jobs
    LEFT JOIN sweeps ON sweeps.id = jobs.sweep_id
    WHERE jobs.sweep_id = ${sweepId}
    GROUP BY jobs.sweep_id
  `
  const decoded = yield* decodeSweepRows(rows)
  return Option.map(Option.fromUndefinedOr(decoded[0]), toSweepSummary)
})

export const countJobsByStatus: Effect.Effect<StatusCounts, DbError, SqlClient.SqlClient> =
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient
    const counts = sql.literal(STATUS_COUNT_COLUMNS)
    const rows = yield* sql`SELECT ${counts} FROM jobs`
    return yield* decodeStatusCounts(rows[0])
  })

const allJobs = countJobsByStatus.pipe(
  Effect.map((counts): JobsInScope => ({
    sweepId: Option.none(),
    sweep: Option.none(),
    counts,
  })),
)

// An unknown sweep covers no jobs.
const oneSweep = (sweepId: string) =>
  findSweep(sweepId).pipe(
    Effect.map((found): JobsInScope => ({
      sweepId: Option.some(sweepId),
      sweep: found,
      counts: Option.match(found, { onNone: () => EMPTY_COUNTS, onSome: (sweep) => sweep.counts }),
    })),
  )

// Before any sweep exists, there is no latest sweep and so no jobs.
const latestSweep = findLatestSweepId.pipe(
  Effect.flatMap(
    Option.match({
      onNone: () => Effect.succeedNone,
      onSome: (sweepId) => Effect.asSome(oneSweep(sweepId)),
    }),
  ),
)

export const resolveScope = (
  scope: JobScope,
): Effect.Effect<Option.Option<JobsInScope>, DbError, SqlClient.SqlClient> =>
  Match.value(scope).pipe(
    Match.when({ scope: "latest" }, () => latestSweep),
    Match.when({ scope: "all" }, () => Effect.asSome(allJobs)),
    Match.when({ scope: "sweep" }, ({ sweepId }) => Effect.asSome(oneSweep(sweepId))),
    Match.exhaustive,
  )

const emptyJobList: JobList = { jobs: [], sweep: Option.none(), counts: EMPTY_COUNTS }

const listJobsInScope = Effect.fn("db.jobs.listJobsInScope")(function* (
  inScope: JobsInScope,
  filter: JobFilter,
): Effect.fn.Return<JobList, DbError, SqlClient.SqlClient> {
  const sql = yield* SqlClient.SqlClient
  const columns = sql.literal(JOB_SELECT_COLUMNS)
  const orderBy = sql.literal(orderByClause(filter.sort ?? "id", filter.descending ?? true))
  const clauses = Array.getSomes([
    Option.map(inScope.sweepId, (sweepId) => sql`sweep_id = ${sweepId}`),
    Option.map(Option.fromUndefinedOr(filter.status), (status) => sql`status = ${status}`),
    Option.map(Option.fromUndefinedOr(filter.instance), (instance) => sql`instance LIKE ${`%${instance}%`}`),
  ])
  const rows = yield* sql`
    SELECT ${columns} FROM jobs WHERE ${sql.and(clauses)} ORDER BY ${orderBy}
  `
  const jobs = yield* decodeJobRows(rows)
  return { jobs, sweep: inScope.sweep, counts: inScope.counts }
})

// Newest first by default.
export const listJobs = (filter: JobFilter): Effect.Effect<JobList, DbError, SqlClient.SqlClient> =>
  resolveScope(filter).pipe(
    Effect.flatMap(
      Option.match({
        onNone: () => Effect.succeed(emptyJobList),
        onSome: (inScope) => listJobsInScope(inScope, filter),
      }),
    ),
  )

export const listJobsBySweepId = (sweepId: string) =>
  listJobs({ scope: "sweep", sweepId }).pipe(
    Effect.map((result) => result.jobs),
  )

// Latest sweep first.
export const listSweeps: Effect.Effect<ReadonlyArray<SweepSummary>, DbError, SqlClient.SqlClient> =
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient
    const columns = sql.literal(SWEEP_SUMMARY_COLUMNS)
    const rows = yield* sql`
      SELECT ${columns}
      FROM jobs
      LEFT JOIN sweeps ON sweeps.id = jobs.sweep_id
      WHERE jobs.sweep_id IS NOT NULL
      GROUP BY jobs.sweep_id
      ORDER BY MAX(jobs.id) DESC
    `
    const decoded = yield* decodeSweepRows(rows)
    return Array.map(decoded, toSweepSummary)
  })
