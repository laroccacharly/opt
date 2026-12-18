import {
  Array,
  Cause,
  Context,
  Effect,
  Exit,
  Fiber,
  Layer,
  Option,
  type PlatformError,
  type Schema,
  type Scope,
  Semaphore,
} from "effect"
import { SecureRandom } from "effect/crypto"
import { ChildProcessSpawner } from "effect/process"
import { SqlClient, type SqlError } from "effect/sql"

import type { JobRequest } from "#shared/job"
import type { WorkerMetrics } from "#shared/metrics"
import {
  insertJob,
  recordJobCancelled,
  recordJobError,
  recordJobStarted,
  recordJobSuccess,
} from "../db/jobs.ts"
import { refreshRelativeMetrics } from "../db/relative-metrics.ts"
import { type InvalidJobThreadsError, InvalidSolveArgumentError } from "#shared/errors"

import { DEFAULT_MAX_CORES } from "../constants.ts"
import { Paths } from "../paths.ts"
import { nowIso } from "../time.ts"
import { MissingInsertedJobError, type WorkerError } from "../errors.ts"
import { type WorkerCommand, defaultWorkerCommand, spawnWorker } from "./process.ts"
import { type PhaseGate, isPhase1Job, makePhaseGate } from "./phase-gate.ts"
import { type AcceptedJob, acceptJobRequest } from "./request.ts"
import { resolveSources } from "./sources.ts"

export interface WorkerPoolConfig {
  readonly maxCores?: number
  readonly worker?: WorkerCommand
}

export interface JobRef {
  readonly id: number
  readonly ref: string
}

export interface SubmittedJob extends JobRef {
  readonly wait: Effect.Effect<void, SqlError.SqlError>
}

export interface PersistedJob {
  readonly id: number
  readonly job: AcceptedJob
}

export type WorkerPoolSubmitError =
  | InvalidJobThreadsError
  | InvalidSolveArgumentError
  | SqlError.SqlError
  | Schema.SchemaError

const formatWorkerCause = (
  cause: Cause.Cause<WorkerError | PlatformError.PlatformError>,
): string => {
  const failure = Cause.findErrorOption(cause)
  if (Option.isSome(failure)) {
    return `${failure.value._tag}: ${failure.value.message}`
  }
  return Cause.pretty(cause)
}

const validateMaxCores = (maxCores: number) => {
  if (!Number.isInteger(maxCores) || maxCores < 1) {
    return Effect.fail(
      new InvalidSolveArgumentError({
        message: `maxCores must be a positive integer, got ${maxCores}`,
      }),
    )
  }
  return Effect.succeed(maxCores)
}

type WorkerOutcomeExit = Exit.Exit<WorkerMetrics, WorkerError | PlatformError.PlatformError>

const persistJobOutcome = (ref: string, exit: WorkerOutcomeExit, completedAt: string) => {
  if (Exit.isSuccess(exit)) {
    return recordJobSuccess(ref, exit.value, completedAt)
  }
  return recordJobError(ref, formatWorkerCause(exit.cause), completedAt)
}

// A run that never produced an outcome was interrupted, since any other failure is rethrown first.
const persistJobEnd = <E>(ref: string, runExit: Exit.Exit<WorkerOutcomeExit, E>, completedAt: string) => {
  if (Exit.isFailure(runExit)) {
    return recordJobCancelled(ref, completedAt)
  }
  return persistJobOutcome(ref, runExit.value, completedAt)
}

// A job's outcome can move its instance's best known objective, and so every primal gap on it.
// A row that fails to decode is a bug, not a failure the pool can handle.
const recordWithRelativeMetrics = (
  request: AcceptedJob["request"],
  record: Effect.Effect<void, SqlError.SqlError, SqlClient.SqlClient>,
): Effect.Effect<void, SqlError.SqlError, SqlClient.SqlClient> =>
  SqlClient.SqlClient.use((sql) =>
    sql.withTransaction(
      record.pipe(
        Effect.andThen(refreshRelativeMetrics(Array.fromNullishOr(request.instance))),
        Effect.catchTag("SchemaError", Effect.die),
        Effect.asVoid,
      ),
    ),
  )

// Runs `start` holding the job's cores. A phase 2 job also waits until no phase 1 job is pending,
// checked again once it holds its cores, since a phase 1 job may have launched meanwhile.
const withStartSlot = <A, E, R>(
  semaphore: Semaphore.Semaphore,
  gate: PhaseGate,
  request: AcceptedJob["request"],
  start: Effect.Effect<A, E, R>,
): Effect.Effect<A, E, R> => {
  const withCores = semaphore.withPermits(request.parameters.threads)
  if (isPhase1Job(request)) {
    return withCores(start)
  }
  const startIfIdle = gate.isIdle.pipe(
    Effect.flatMap((idle) => {
      if (!idle) {
        return Effect.succeedNone
      }
      return Effect.asSome(start)
    }),
  )
  return gate.awaitIdle.pipe(
    Effect.andThen(withCores(startIfIdle)),
    Effect.flatMap(
      Option.match({
        onNone: () => withStartSlot(semaphore, gate, request, start),
        onSome: Effect.succeed,
      }),
    ),
  )
}

const makePool = Effect.fn("worker.pool.makePool")(function* (
  config?: WorkerPoolConfig,
): Effect.fn.Return<
  WorkerPool["Service"],
  InvalidSolveArgumentError,
  ChildProcessSpawner.ChildProcessSpawner | SqlClient.SqlClient | SecureRandom.SecureRandom | Paths | Scope.Scope
> {
  const maxCores = yield* validateMaxCores(config?.maxCores ?? DEFAULT_MAX_CORES)
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
  const sql = yield* SqlClient.SqlClient
  const random = yield* SecureRandom.SecureRandom
  const paths = yield* Paths
  const poolScope = yield* Effect.scope
  const semaphore = yield* Semaphore.make(maxCores)
  const gate = yield* makePhaseGate

  const worker = config?.worker ?? (yield* defaultWorkerCommand)

  const executeJob = ({ ref, request }: AcceptedJob): Effect.Effect<void, SqlError.SqlError> =>
    Effect.uninterruptibleMask((restore) =>
      Effect.gen(function* () {
        const runExit = yield* restore(
          withStartSlot(
            semaphore,
            gate,
            request,
            Effect.gen(function* () {
              const startedAt = yield* nowIso
              yield* Effect.uninterruptible(recordJobStarted(ref, startedAt))
              const workerRequest = yield* resolveSources(request)
              return yield* spawnWorker(worker, workerRequest).pipe(Effect.exit)
            }),
          ),
        ).pipe(Effect.exit)
        if (Exit.isFailure(runExit) && !Cause.hasInterruptsOnly(runExit.cause)) {
          return yield* Effect.failCause(runExit.cause)
        }
        const completedAt = yield* nowIso
        yield* recordWithRelativeMetrics(request, persistJobEnd(ref, runExit, completedAt))
      }),
    ).pipe(
      Effect.provideService(SqlClient.SqlClient, sql),
      Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner),
      Effect.provideService(Paths, paths),
    )

  const accept = (request: JobRequest) =>
    acceptJobRequest(request, maxCores).pipe(Effect.provideService(SecureRandom.SecureRandom, random))

  const insertAccepted = (job: AcceptedJob) =>
    insertJob(job.ref, job.request).pipe(Effect.provideService(SqlClient.SqlClient, sql))

  // A phase 1 job counts as pending from launch until its outcome is recorded.
  const executeTracked = (job: AcceptedJob): Effect.Effect<void, SqlError.SqlError> => {
    if (isPhase1Job(job.request)) {
      return executeJob(job).pipe(Effect.ensuring(gate.leave))
    }
    return executeJob(job)
  }

  const forkJob = ({ id, job }: PersistedJob) =>
    Effect.forkIn(executeTracked(job), poolScope, { startImmediately: true }).pipe(
      Effect.map((fiber): SubmittedJob => ({ id, ref: job.ref, wait: Fiber.join(fiber) })),
    )

  // Every phase 1 job of the batch is pending before any job forks, so no phase 2 job of the
  // batch can start ahead of them.
  const launchBatch = (jobs: ReadonlyArray<PersistedJob>) =>
    Effect.forEach(
      Array.filter(jobs, ({ job }) => isPhase1Job(job.request)),
      () => gate.enter,
      { concurrency: 1, discard: true },
    ).pipe(Effect.andThen(Effect.forEach(jobs, forkJob, { concurrency: 1 })))

  const submit = Effect.fn("WorkerPool.submit")(function* (request: JobRequest) {
    const job = yield* accept(request)
    const row = yield* insertAccepted(job)
    const [submitted] = yield* launchBatch([{ id: row.id, job }])
    if (submitted === undefined) {
      return yield* Effect.die(new MissingInsertedJobError({ ref: job.ref }))
    }
    return submitted
  })

  // Validates and records the whole batch before starting any of it.
  const submitAll = Effect.fn("WorkerPool.submitAll")(function* (requests: ReadonlyArray<JobRequest>) {
    const jobs = yield* Effect.forEach(requests, accept, { concurrency: 1 })
    const rows = yield* sql.withTransaction(Effect.forEach(jobs, insertAccepted, { concurrency: 1 }))
    const persisted = yield* Effect.forEach(
      jobs,
      (job, index) => {
        const row = rows[index]
        if (row === undefined) {
          return Effect.die(new MissingInsertedJobError({ ref: job.ref }))
        }
        return Effect.succeed({ id: row.id, job })
      },
      { concurrency: 1 },
    )
    return yield* launchBatch(persisted)
  })

  const launchPersisted = Effect.fn("WorkerPool.launchPersisted")(function* (jobs: ReadonlyArray<PersistedJob>) {
    return yield* launchBatch(jobs)
  })

  const runAll = Effect.fn("WorkerPool.runAll")(function* (requests: ReadonlyArray<JobRequest>) {
    const submitted = yield* submitAll(requests)
    yield* Effect.forEach(submitted, (job) => job.wait, {
      concurrency: "unbounded",
      discard: true,
    })
    return Array.map(submitted, ({ id, ref }) => ({ id, ref }))
  })

  return WorkerPool.of({ maxCores, submit, submitAll, launchPersisted, runAll })
})

export class WorkerPool extends Context.Service<
  WorkerPool,
  {
    readonly maxCores: number
    readonly submit: (request: JobRequest) => Effect.Effect<SubmittedJob, WorkerPoolSubmitError>
    readonly submitAll: (
      requests: ReadonlyArray<JobRequest>,
    ) => Effect.Effect<ReadonlyArray<SubmittedJob>, WorkerPoolSubmitError>
    readonly launchPersisted: (
      jobs: ReadonlyArray<PersistedJob>,
    ) => Effect.Effect<ReadonlyArray<SubmittedJob>>
    readonly runAll: (
      requests: ReadonlyArray<JobRequest>,
    ) => Effect.Effect<ReadonlyArray<JobRef>, WorkerPoolSubmitError>
  }
>()("opt/worker/pool/WorkerPool") {
  static readonly layer = (
    config?: WorkerPoolConfig,
  ): Layer.Layer<
    WorkerPool,
    InvalidSolveArgumentError,
    ChildProcessSpawner.ChildProcessSpawner | SqlClient.SqlClient | SecureRandom.SecureRandom | Paths
  > => Layer.effect(WorkerPool, makePool(config))

  static readonly Default = WorkerPool.layer()
}

export const submitJob = (
  request: JobRequest,
): Effect.Effect<SubmittedJob, WorkerPoolSubmitError, WorkerPool> =>
  WorkerPool.use((pool) => pool.submit(request))

export const runAllJobs = (
  requests: ReadonlyArray<JobRequest>,
): Effect.Effect<ReadonlyArray<JobRef>, WorkerPoolSubmitError, WorkerPool> =>
  WorkerPool.use((pool) => pool.runAll(requests))
