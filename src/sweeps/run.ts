import { Array, Effect, type FileSystem, Option, Record, type Schema } from "effect"
import type { Digest } from "effect/crypto"
import { SqlClient, type SqlError } from "effect/sql"

import { sourceEntries } from "#shared/data-sources"
import { InvalidSweepDefinitionError } from "#shared/errors"
import type { DecodedJobRequest, JobSourceRefs } from "#shared/job"
import type { SweepDefinition, SweepPlan } from "#shared/sweep"

import { insertJob, listSweepJobStates, resetCancelledJob, upsertSweep } from "../db/index.ts"
import type { Paths } from "../paths.ts"
import type { NativeSolver } from "../solve/index.ts"
import { type PersistedJob, WorkerPool } from "../worker/index.ts"
import { type ExpandedSweepJob, type ResetSweepJob, diffSweep } from "./diff.ts"
import { type ExpandedSweep, type SweepExpandError, expandSweeps } from "./expand.ts"
import { nowIso } from "../time.ts"

export type SweepPlanError = SweepExpandError | SqlError.SqlError | Schema.SchemaError

const selectTargetSweeps = (
  expanded: ReadonlyArray<ExpandedSweep>,
  targetIds?: ReadonlyArray<string>,
): Effect.Effect<ReadonlyArray<ExpandedSweep>, InvalidSweepDefinitionError> => {
  if (targetIds === undefined) {
    return Effect.succeed(expanded)
  }
  const available = new Set(Array.map(expanded, (sweep) => sweep.id))
  for (const id of targetIds) {
    if (!available.has(id)) {
      return Effect.fail(new InvalidSweepDefinitionError({ message: `Target sweep "${id}" not found in request` }))
    }
  }
  const wanted = new Set(targetIds)
  return Effect.succeed(Array.filter(expanded, (sweep) => wanted.has(sweep.id)))
}

const toJobRequest = (job: ExpandedSweepJob): DecodedJobRequest => {
  const base = {
    path: job.path,
    parameters: job.parameters,
    ref: job.ref,
    sweepId: job.sweepId,
    instance: job.instance,
  }
  const sources = sourceEntries(job.sources)
  if (sources.length === 0) {
    return base
  }
  const sourceRefs: JobSourceRefs = Record.fromEntries(Array.map(sources, ([name, source]) => [name, source.ref]))
  return { ...base, sourceRefs }
}

const toPersistedJob = (id: number, job: ExpandedSweepJob): PersistedJob => ({
  id,
  job: { ref: job.ref, request: toJobRequest(job) },
})

const insertMissingJob = Effect.fn("sweeps.run.insertMissingJob")(function* (
  job: ExpandedSweepJob,
): Effect.fn.Return<PersistedJob, SqlError.SqlError | Schema.SchemaError, SqlClient.SqlClient> {
  const row = yield* insertJob(job.ref, toJobRequest(job), Option.some(job.inputHash))
  return toPersistedJob(row.id, job)
})

const resetMissingJob = Effect.fn("sweeps.run.resetMissingJob")(function* (
  entry: ResetSweepJob,
): Effect.fn.Return<ReadonlyArray<PersistedJob>, SqlError.SqlError | Schema.SchemaError, SqlClient.SqlClient> {
  const maybeId = yield* resetCancelledJob(entry.existingId)
  return Option.match(maybeId, {
    onNone: (): ReadonlyArray<PersistedJob> => [],
    onSome: (id): ReadonlyArray<PersistedJob> => [toPersistedJob(id, entry.job)],
  })
})

// A sweep's plan, and the jobs it inserted or reset that are now waiting to run.
interface PersistedSweep {
  readonly plan: SweepPlan
  readonly toLaunch: ReadonlyArray<PersistedJob>
}

const persistOneSweep = Effect.fn("sweeps.run.persistOneSweep")(function* (
  sweep: ExpandedSweep,
  now: string,
): Effect.fn.Return<PersistedSweep, SqlError.SqlError | Schema.SchemaError, SqlClient.SqlClient> {
  yield* upsertSweep(sweep.id, sweep.name, now)
  const existing = yield* listSweepJobStates(sweep.id)
  const diff = diffSweep(sweep.id, sweep.name, sweep.jobs, existing)
  const inserted = yield* Effect.forEach(diff.toInsert, insertMissingJob, { concurrency: 1 })
  const resetNested = yield* Effect.forEach(diff.toReset, resetMissingJob, { concurrency: 1 })
  return { plan: diff.plan, toLaunch: [...inserted, ...resetNested.flat()] }
})

export const planSweeps = Effect.fn("sweeps.run.planSweeps")(function* (
  rawSweeps: ReadonlyArray<SweepDefinition>,
  maxCores: number,
  targetIds?: ReadonlyArray<string>,
): Effect.fn.Return<
  ReadonlyArray<SweepPlan>,
  SweepPlanError,
  SqlClient.SqlClient | NativeSolver | Digest.Digest | FileSystem.FileSystem | Paths
> {
  const expanded = yield* expandSweeps(rawSweeps, maxCores)
  const targets = yield* selectTargetSweeps(expanded, targetIds)
  return yield* Effect.forEach(
    targets,
    (sweep) =>
      listSweepJobStates(sweep.id).pipe(
        Effect.map((existing) => diffSweep(sweep.id, sweep.name, sweep.jobs, existing).plan),
      ),
    { concurrency: 1 },
  )
})

// Diffs and persists every sweep in one transaction, so concurrent applies cannot double-submit.
// Phase 2 jobs are queued with phase 1 ones; the pool starts them once phase 1 is done.
const persistSweeps = Effect.fn("sweeps.run.persistSweeps")(function* (
  sweeps: ReadonlyArray<ExpandedSweep>,
  now: string,
): Effect.fn.Return<ReadonlyArray<PersistedSweep>, SqlError.SqlError | Schema.SchemaError, SqlClient.SqlClient> {
  const sql = yield* SqlClient.SqlClient
  return yield* sql.withTransaction(Effect.forEach(sweeps, (sweep) => persistOneSweep(sweep, now), { concurrency: 1 }))
})

export const applySweeps = Effect.fn("sweeps.run.applySweeps")(function* (
  rawSweeps: ReadonlyArray<SweepDefinition>,
  targetIds?: ReadonlyArray<string>,
): Effect.fn.Return<
  ReadonlyArray<SweepPlan>,
  SweepPlanError,
  WorkerPool | SqlClient.SqlClient | NativeSolver | Digest.Digest | FileSystem.FileSystem | Paths
> {
  const pool = yield* WorkerPool
  const expanded = yield* expandSweeps(rawSweeps, pool.maxCores)
  const targets = yield* selectTargetSweeps(expanded, targetIds)
  const now = yield* nowIso
  const results = yield* persistSweeps(targets, now)
  yield* pool.launchPersisted(Array.flatMap(results, (result) => result.toLaunch))
  return Array.map(results, (result) => result.plan)
})
