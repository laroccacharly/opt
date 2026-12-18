import { Array, Effect } from "effect"
import { HttpApiBuilder } from "effect/http-api"

import { OptApi } from "#shared/api"
import {
  countJobsByStatus,
  getJobByRef,
  listComparisons,
  listHistograms,
  listJobs,
  listSweeps,
  refreshRelativeMetrics,
} from "../db/index.ts"
import { applySweeps, planSweeps, pruneSweeps } from "../sweeps/index.ts"
import { WorkerPool } from "../worker/index.ts"

// Database and file failures are the server's fault, so they answer 500 rather than join the API's errors.

export const jobsHandlers = HttpApiBuilder.group(
  OptApi,
  "jobs",
  Effect.fn("server.handlers.jobs")(function* (handlers) {
    const pool = yield* WorkerPool
    return handlers
      .handle("health", () =>
        countJobsByStatus.pipe(
          Effect.map((counts) => ({
            maxCores: pool.maxCores,
            counts,
          })),
          Effect.orDie,
        ),
      )
      .handle("listSweeps", () => listSweeps.pipe(Effect.orDie))
      .handle("listJobs", ({ query }) => listJobs(query).pipe(Effect.orDie))
      .handle("getJob", ({ query }) =>
        getJobByRef(query.ref).pipe(
          Effect.catchTag(["SqlError", "SchemaError"], Effect.die),
        ),
      )
      .handle("submitJobs", ({ payload }) =>
        pool.submitAll(payload.jobs).pipe(
          Effect.map((submitted) => ({ refs: Array.map(submitted, (job) => job.ref) })),
          Effect.catchTag(["SqlError", "SchemaError"], Effect.die),
        ),
      )
  }),
)

export const chartsHandlers = HttpApiBuilder.group(OptApi, "charts", (handlers) =>
  Effect.succeed(
    handlers
      .handle("listHistograms", ({ query }) => listHistograms(query).pipe(Effect.orDie))
      .handle("listComparisons", ({ query }) => listComparisons(query).pipe(Effect.orDie)),
  ),
)

export const metricsHandlers = HttpApiBuilder.group(OptApi, "metrics", (handlers) =>
  Effect.succeed(handlers.handle("refresh", () => refreshRelativeMetrics("all").pipe(Effect.orDie))),
)

export const sweepsHandlers = HttpApiBuilder.group(
  OptApi,
  "sweeps",
  Effect.fn("server.handlers.sweeps")(function* (handlers) {
    const pool = yield* WorkerPool
    return handlers
      .handle("plan", ({ payload }) =>
        planSweeps(payload.sweeps, pool.maxCores, payload.targetIds).pipe(
          Effect.catchTag(["SqlError", "SchemaError", "PlatformError"], Effect.die),
        ),
      )
      .handle("apply", ({ payload }) =>
        applySweeps(payload.sweeps, payload.targetIds).pipe(
          Effect.catchTag(["SqlError", "SchemaError", "PlatformError"], Effect.die),
        ),
      )
      .handle("prune", ({ payload }) =>
        pruneSweeps(payload.sweeps, pool.maxCores, payload.dryRun).pipe(
          Effect.catchTag(["SqlError", "SchemaError", "PlatformError"], Effect.die),
        ),
      )
  }),
)
