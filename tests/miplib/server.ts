import { Array, Duration, Effect, Schedule, type Schema } from "effect"
import type { HttpClientError } from "effect/http"

import {
  type InvalidJobThreadsError,
  type InvalidSolveArgumentError,
  type Job,
  type JobRequest,
  OptClient,
  OptRequestError,
} from "#shared"

// The suites submit to the running opt server, which owns the database.

const POLL_INTERVAL = Duration.seconds(1)

const isFinished = (job: Job) => job.status !== "queued" && job.status !== "running"

const unreachable = (cause: unknown) =>
  new OptRequestError({
    endpoint: "/api/health",
    cause: `${String(cause)}. Start it with "opt service install" or "opt service run".`,
  })

const ensureServerUp = Effect.gen(function* () {
  const client = yield* OptClient
  return yield* client.jobs.health().pipe(Effect.mapError(unreachable))
})

const sweepJobs = Effect.fn("tests.miplib.server.sweepJobs")(function* (
  sweepId: string,
): Effect.fn.Return<ReadonlyArray<Job>, HttpClientError.HttpClientError | Schema.SchemaError, OptClient> {
  const client = yield* OptClient
  const result = yield* client.jobs.listJobs({ query: { scope: "sweep", sweepId } })
  return result.jobs
})

type SubmitError =
  | OptRequestError
  | InvalidJobThreadsError
  | InvalidSolveArgumentError
  | HttpClientError.HttpClientError
  | Schema.SchemaError

// Polls the sweep until every job has an outcome.
export const submitAndWait = Effect.fn("tests.miplib.server.submitAndWait")(function* (
  sweepId: string,
  jobs: ReadonlyArray<JobRequest>,
): Effect.fn.Return<ReadonlyArray<Job>, SubmitError, OptClient> {
  const client = yield* OptClient
  yield* ensureServerUp
  yield* client.jobs.submitJobs({ payload: { jobs: Array.map(jobs, (job) => ({ ...job, sweepId })) } })
  return yield* sweepJobs(sweepId).pipe(
    Effect.repeat({
      schedule: Schedule.spaced(POLL_INTERVAL),
      until: (rows) => rows.length === jobs.length && Array.every(rows, isFinished),
    }),
  )
})
