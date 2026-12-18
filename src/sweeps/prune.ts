import { Array, Effect, FileSystem, Option, type PlatformError, type Schema } from "effect"
import type { Digest } from "effect/crypto"
import { SqlClient, type SqlError } from "effect/sql"

import { JobsActiveError } from "#shared/errors"
import type { SweepDefinition, SweepPrune } from "#shared/sweep"

import {
  type SweepJobRow,
  countJobsByStatus,
  deleteJobs,
  deleteSweepsWithoutJobs,
  listAllSweepJobs,
  refreshRelativeMetrics,
} from "../db/index.ts"
import type { NativeSolver } from "../solve/index.ts"
import { Paths } from "../paths.ts"
import { type ExpandedSweep, expandSweeps } from "./expand.ts"
import type { SweepPlanError } from "./run.ts"

export const selectOrphans = (
  sweeps: ReadonlyArray<ExpandedSweep>,
  rows: ReadonlyArray<SweepJobRow>,
): ReadonlyArray<SweepJobRow> => {
  const declared = new Set(Array.flatMap(sweeps, (sweep) => Array.map(sweep.jobs, (job) => `${sweep.id}/${job.inputHash}`)))
  return Array.filter(
    rows,
    (row) => Option.isNone(row.inputHash) || !declared.has(`${row.sweepId}/${row.inputHash.value}`),
  )
}

// A queued or running job has a fiber that still writes to its row.
const failIfJobsActive = Effect.gen(function* () {
  const counts = yield* countJobsByStatus
  const active = counts.queued + counts.running
  if (active > 0) {
    return yield* new JobsActiveError({ active })
  }
})

const listOrphans = (sweeps: ReadonlyArray<ExpandedSweep>) =>
  listAllSweepJobs.pipe(Effect.map((rows) => selectOrphans(sweeps, rows)))

const deleteOrphanRows = Effect.fn("sweeps.prune.deleteOrphanRows")(function* (
  sweeps: ReadonlyArray<ExpandedSweep>,
): Effect.fn.Return<
  ReadonlyArray<SweepJobRow>,
  JobsActiveError | SqlError.SqlError | Schema.SchemaError,
  SqlClient.SqlClient
> {
  const sql = yield* SqlClient.SqlClient
  return yield* sql.withTransaction(
    Effect.gen(function* () {
      yield* failIfJobsActive
      const orphans = yield* listOrphans(sweeps)
      yield* deleteJobs(Array.map(orphans, (row) => row.id))
      yield* deleteSweepsWithoutJobs
      // A deleted job may have held its instance's best known objective.
      yield* refreshRelativeMetrics("all")
      return orphans
    }),
  )
})

// After the commit, so a rollback never leaves rows whose solution files are gone.
const removeSolutionFiles = Effect.fn("sweeps.prune.removeSolutionFiles")(function* (
  orphans: ReadonlyArray<SweepJobRow>,
): Effect.fn.Return<void, PlatformError.PlatformError, FileSystem.FileSystem | Paths> {
  const fs = yield* FileSystem.FileSystem
  const paths = yield* Paths
  yield* Effect.forEach(orphans, (row) => fs.remove(paths.solutionFilePath(row.ref), { force: true }), {
    concurrency: 16,
    discard: true,
  })
})

const toSweepPrune = (orphans: ReadonlyArray<SweepJobRow>, dryRun: boolean): SweepPrune => ({
  dryRun,
  pruned: Array.map(orphans, (row) => ({ sweepId: row.sweepId, ref: row.ref })),
})

export const pruneSweeps = Effect.fn("sweeps.prune.pruneSweeps")(function* (
  rawSweeps: ReadonlyArray<SweepDefinition>,
  maxCores: number,
  dryRun: boolean,
): Effect.fn.Return<
  SweepPrune,
  SweepPlanError | JobsActiveError,
  SqlClient.SqlClient | NativeSolver | Digest.Digest | FileSystem.FileSystem | Paths
> {
  const expanded = yield* expandSweeps(rawSweeps, maxCores)
  if (dryRun) {
    const orphans = yield* listOrphans(expanded)
    return toSweepPrune(orphans, dryRun)
  }
  const orphans = yield* deleteOrphanRows(expanded)
  yield* removeSolutionFiles(orphans)
  return toSweepPrune(orphans, dryRun)
})
