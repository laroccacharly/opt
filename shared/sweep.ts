import { Effect, Schema } from "effect"

import { StatusCounts } from "./job-status.ts"
import { ModelPath } from "./model.ts"
import { Parameters } from "./parameters.ts"

export const SweepId = Schema.String.check(
  Schema.isPattern(/^[A-Za-z0-9][A-Za-z0-9._-]*$/u, {
    message: "Sweep id must be a slug starting with a letter or digit (letters, digits, \".\", \"_\", \"-\")",
  }),
)

// The latest sweep is the one holding the newest job.
export const LatestSweepScope = Schema.Struct({ scope: Schema.Literal("latest") })
export const AllJobsScope = Schema.Struct({ scope: Schema.Literal("all") })
export const OneSweepScope = Schema.Struct({ scope: Schema.Literal("sweep"), sweepId: SweepId })

export const JobScope = Schema.Union([LatestSweepScope, AllJobsScope, OneSweepScope])

export type JobScope = typeof JobScope.Type

export const SweepSummary = Schema.Struct({
  sweepId: Schema.String,
  name: Schema.String,
  label: Schema.String,
  total: Schema.Int,
  active: Schema.Int,
  counts: StatusCounts,
  startedAt: Schema.Option(Schema.String),
  completedAt: Schema.Option(Schema.String),
  // None while the sweep still has queued or running jobs.
  finishedAt: Schema.Option(Schema.String),
})

export type SweepSummary = typeof SweepSummary.Type

export const SweepMiplibModel = Schema.Struct({ miplib: Schema.NonEmptyString })

export type SweepMiplibModel = typeof SweepMiplibModel.Type

export const SweepPathModel = Schema.Struct({
  path: ModelPath,
  // Resolved by the CLI against the sweep file's directory; `path` stays as declared, for display.
  resolvedPath: Schema.optionalKey(ModelPath),
})

export type SweepPathModel = typeof SweepPathModel.Type

export const SweepModel = Schema.Union([SweepMiplibModel, SweepPathModel])

export type SweepModel = typeof SweepModel.Type

// "miplib" is every MIPLIB benchmark instance.
const SweepModels = Schema.Union([Schema.Literal("miplib"), Schema.NonEmptyArray(SweepModel)])

// One parameter set, or a list of them: every model runs with every set.
const SweepParameters = Schema.Union([Parameters, Schema.NonEmptyArray(Parameters)])

export const SweepDefinition = Schema.Struct({
  id: SweepId,
  name: Schema.NonEmptyString,
  models: SweepModels,
  parameters: SweepParameters.pipe(Schema.withDecodingDefault(Effect.succeed({}))),
})

export type SweepDefinition = typeof SweepDefinition.Encoded
export type DecodedSweepDefinition = typeof SweepDefinition.Type

// Identity helper that gives sweep files type checking without runtime overhead.
export const defineSweep = (sweep: SweepDefinition): SweepDefinition => sweep

export const MissingSweepJob = Schema.Struct({
  inputHash: Schema.String,
  model: Schema.String,
  parameters: Parameters,
})

export type MissingSweepJob = typeof MissingSweepJob.Type

export const SweepPlan = Schema.Struct({
  sweepId: Schema.String,
  name: Schema.String,
  total: Schema.Int,
  done: Schema.Int,
  failed: Schema.Int,
  inProgress: Schema.Int,
  missing: Schema.Int,
  orphaned: Schema.Int,
  missingJobs: Schema.Array(MissingSweepJob),
  orphanedRefs: Schema.Array(Schema.String),
})

export type SweepPlan = typeof SweepPlan.Type

export const PrunedSweepJob = Schema.Struct({
  sweepId: Schema.String,
  ref: Schema.String,
})

export type PrunedSweepJob = typeof PrunedSweepJob.Type

export const SweepPrune = Schema.Struct({
  dryRun: Schema.Boolean,
  pruned: Schema.Array(PrunedSweepJob),
})

export type SweepPrune = typeof SweepPrune.Type
