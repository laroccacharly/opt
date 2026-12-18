import { Array, Option, pipe } from "effect"

import type { DataSourceName } from "#shared/constants"
import type { DecodedParameters } from "#shared/parameters"
import type { MissingSweepJob, SweepPlan } from "#shared/sweep"

import type { SweepJobStateRow } from "../db/index.ts"

export interface ExpandedSweepJob {
  readonly inputHash: string
  readonly ref: string
  readonly sweepId: string
  readonly model: string
  readonly modelSha256: string
  readonly instance: string
  readonly path: string
  readonly parameters: DecodedParameters
  // The source jobs it reads: the needed sources that have a job for its instance.
  readonly sources: SourceJobs
}

export type SourceJobs = { readonly [Name in DataSourceName]?: ExpandedSweepJob }

export interface ResetSweepJob {
  readonly existingId: number
  readonly job: ExpandedSweepJob
}

export interface SweepDiff {
  readonly plan: SweepPlan
  readonly toInsert: ReadonlyArray<ExpandedSweepJob>
  readonly toReset: ReadonlyArray<ResetSweepJob>
}

const toMissingJob = (job: ExpandedSweepJob): MissingSweepJob => ({
  inputHash: job.inputHash,
  model: job.model,
  parameters: job.parameters,
})

const indexByInputHash = (
  existing: ReadonlyArray<SweepJobStateRow>,
): ReadonlyMap<string, SweepJobStateRow> => {
  const byKey = new Map<string, SweepJobStateRow>()
  for (const row of existing) {
    if (Option.isSome(row.inputHash)) {
      byKey.set(row.inputHash.value, row)
    }
  }
  return byKey
}

const findOrphanedRefs = (
  existing: ReadonlyArray<SweepJobStateRow>,
  declaredHashes: ReadonlySet<string>,
): ReadonlyArray<string> =>
  pipe(
    existing,
    Array.filter((row) => Option.isNone(row.inputHash) || !declaredHashes.has(row.inputHash.value)),
    Array.map((row) => row.ref),
  )

export const diffSweep = (
  sweepId: string,
  name: string,
  declared: ReadonlyArray<ExpandedSweepJob>,
  existing: ReadonlyArray<SweepJobStateRow>,
): SweepDiff => {
  const existingByHash = indexByInputHash(existing)
  const declaredHashes = new Set(Array.map(declared, (job) => job.inputHash))
  const toInsert: ExpandedSweepJob[] = []
  const toReset: ResetSweepJob[] = []
  const missingJobs: MissingSweepJob[] = []

  let done = 0
  let failed = 0
  let inProgress = 0

  for (const job of declared) {
    const row = existingByHash.get(job.inputHash)
    if (row === undefined) {
      toInsert.push(job)
      missingJobs.push(toMissingJob(job))
      continue
    }
    if (row.status === "cancelled") {
      toReset.push({ existingId: row.id, job })
      missingJobs.push(toMissingJob(job))
      continue
    }
    if (row.status === "done") {
      done += 1
      continue
    }
    if (row.status === "failed") {
      failed += 1
      continue
    }
    inProgress += 1
  }

  const orphanedRefs = findOrphanedRefs(existing, declaredHashes)
  const plan: SweepPlan = {
    sweepId,
    name,
    total: declared.length,
    done,
    failed,
    inProgress,
    missing: missingJobs.length,
    orphaned: orphanedRefs.length,
    missingJobs,
    orphanedRefs,
  }

  return { plan, toInsert, toReset }
}
