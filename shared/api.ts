import { Schema } from "effect"
import { HttpApi, HttpApiEndpoint, HttpApiGroup, HttpApiSchema } from "effect/http-api"

import {
  AmbiguousSourceSweepError,
  DuplicateSweepIdError,
  InvalidJobThreadsError,
  InvalidSolveArgumentError,
  InvalidSweepDefinitionError,
  JobNotFoundError,
  JobsActiveError,
  MiplibNotSetupError,
  ModelFileNotFoundError,
  SourceSweepNeedsSourceError,
  UnknownMiplibInstanceError,
  UnknownSourceSweepError,
} from "./errors.ts"
import { Job, JobFilter, JobList, JobRequest, SubmittedJobs } from "./job.ts"
import { StatusCounts } from "./job-status.ts"
import { Comparison, ComparisonQuery } from "./comparison.ts"
import { Histogram } from "./histogram.ts"
import { RelativeMetricsRefresh } from "./metrics.ts"
import { JobScope, SweepDefinition, SweepId, SweepPlan, SweepPrune, SweepSummary } from "./sweep.ts"

export const Health = Schema.Struct({
  maxCores: Schema.Int,
  counts: StatusCounts,
})

export type Health = typeof Health.Type

const sweepPayload = Schema.Struct({ sweeps: SweepDefinition.pipe(Schema.toEncoded, Schema.Array) })
const targetedSweepPayload = Schema.Struct({
  ...sweepPayload.fields,
  targetIds: SweepId.pipe(Schema.Array, Schema.optionalKey),
})

const sweepErrors = [
  InvalidSweepDefinitionError.pipe(HttpApiSchema.status(400)),
  DuplicateSweepIdError.pipe(HttpApiSchema.status(400)),
  UnknownSourceSweepError.pipe(HttpApiSchema.status(400)),
  AmbiguousSourceSweepError.pipe(HttpApiSchema.status(400)),
  SourceSweepNeedsSourceError.pipe(HttpApiSchema.status(400)),
  UnknownMiplibInstanceError.pipe(HttpApiSchema.status(400)),
  MiplibNotSetupError.pipe(HttpApiSchema.status(400)),
  ModelFileNotFoundError.pipe(HttpApiSchema.status(400)),
  InvalidJobThreadsError.pipe(HttpApiSchema.status(400)),
]

export class OptApi extends HttpApi.make("opt").add(
  HttpApiGroup.make("jobs").add(
    HttpApiEndpoint.get("health", "/api/health", { success: Health }),
    HttpApiEndpoint.get("listSweeps", "/api/sweeps", { success: Schema.Array(SweepSummary) }),
    HttpApiEndpoint.get("listJobs", "/api/jobs", {
      query: JobFilter,
      success: JobList,
    }),
    // A query parameter, since benchmark refs hold a slash.
    HttpApiEndpoint.get("getJob", "/api/job", {
      query: { ref: Schema.String },
      success: Job,
      error: JobNotFoundError.pipe(HttpApiSchema.status(404)),
    }),
    // For opt's own tools, such as the MIPLIB suites; the UI only reads.
    // Requests travel encoded, so defaults stay optional; the pool decodes them.
    HttpApiEndpoint.post("submitJobs", "/api/jobs", {
      payload: Schema.Struct({ jobs: JobRequest.pipe(Schema.toEncoded, Schema.Array) }),
      success: SubmittedJobs,
      error: [
        InvalidJobThreadsError.pipe(HttpApiSchema.status(400)),
        InvalidSolveArgumentError.pipe(HttpApiSchema.status(400)),
      ],
    }),
  ),
  // Chart data, counted on the server for the UI to draw as is.
  HttpApiGroup.make("charts").add(
    HttpApiEndpoint.get("listHistograms", "/api/histograms", {
      query: JobScope,
      success: Schema.Array(Histogram),
    }),
    // Each metric averaged per sweep, one comparison per metric in the order asked.
    HttpApiEndpoint.get("listComparisons", "/api/comparisons", {
      query: ComparisonQuery,
      success: Schema.Array(Comparison),
    }),
  ),
  // Metrics that compare the jobs on an instance, such as the primal gap. The server keeps them
  // current as jobs finish; a refresh recomputes them all, for jobs recorded before.
  HttpApiGroup.make("metrics").add(
    HttpApiEndpoint.post("refresh", "/api/metrics/refresh", { success: RelativeMetricsRefresh }),
  ),
  HttpApiGroup.make("sweeps").add(
    HttpApiEndpoint.post("plan", "/api/sweeps/plan", {
      payload: targetedSweepPayload,
      success: Schema.Array(SweepPlan),
      error: sweepErrors,
    }),
    HttpApiEndpoint.post("apply", "/api/sweeps/apply", {
      payload: targetedSweepPayload,
      success: Schema.Array(SweepPlan),
      error: sweepErrors,
    }),
    // Deletes sweep jobs the given sweeps do not declare; refuses while any job is active.
    HttpApiEndpoint.post("prune", "/api/sweeps/prune", {
      payload: Schema.Struct({ ...sweepPayload.fields, dryRun: Schema.Boolean }),
      success: SweepPrune,
      error: [...sweepErrors, JobsActiveError.pipe(HttpApiSchema.status(409))],
    }),
  ),
) {}
