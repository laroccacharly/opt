import { Effect, Record, Schema } from "effect"

import { column, plainValues } from "./column.ts"
import { DATA_SOURCES } from "./constants.ts"
import { JobStatus, StatusCounts } from "./job-status.ts"
import { MetricsRow, metricKeys } from "./metrics.ts"
import { ModelPath } from "./model.ts"
import { Parameters, ParametersRow, parameterKeys } from "./parameters.ts"
import { AllJobsScope, LatestSweepScope, OneSweepScope, SweepSummary } from "./sweep.ts"

// A `jobs` row, each field a column named after its key in snake_case, booleans as bits.
// Each field's `column` annotation is how it shows in the UI's jobs table.
export const JobRow = Schema.Struct({
  id: column(Schema.Int, { label: "ID", group: "Job", format: "integer" }),
  ref: column(Schema.String, { label: "Ref", group: "Job", format: "text" }),
  // A JSON object of the source jobs' refs by data source name, e.g. {"lp": "<ref>"}, so SQL can
  // join through `json_extract(source_refs, '$.lp')`.
  sourceRefs: column(Schema.OptionFromNullOr(Schema.String), { label: "Source refs", group: "Job", format: "text" }),
  sweepId: column(Schema.OptionFromNullOr(Schema.String), { label: "Sweep", group: "Job", format: "text" }),
  instance: column(Schema.OptionFromNullOr(Schema.String), {
    label: "Instance",
    group: "Job",
    format: "name",
    default: true,
    locked: true,
  }),
  status: column(JobStatus, { label: "Status", group: "Job", format: "status", default: true }),
  ...ParametersRow.fields,
  startedAt: column(Schema.OptionFromNullOr(Schema.String), { label: "Started", group: "Timing", format: "clock", default: true }),
  completedAt: column(Schema.OptionFromNullOr(Schema.String), { label: "Completed", group: "Timing", format: "datetime" }),
  ...MetricsRow.fields,
  error: column(Schema.OptionFromNullOr(Schema.String), { label: "Error", group: "Job", format: "text" }),
})

export const Job = plainValues(JobRow.fields)

export type Job = typeof Job.Type

export const SortColumn = Schema.Literals(["id", "instance", "status", "startedAt", ...parameterKeys, ...metricKeys])

export type SortColumn = typeof SortColumn.Type

const jobListOptions = {
  status: Schema.optionalKey(JobStatus),
  instance: Schema.optionalKey(Schema.String),
  sort: Schema.optionalKey(SortColumn),
  descending: Schema.optionalKey(Schema.Boolean),
}

export const JobFilter = Schema.Union([
  Schema.Struct({ ...LatestSweepScope.fields, ...jobListOptions }),
  Schema.Struct({ ...AllJobsScope.fields, ...jobListOptions }),
  Schema.Struct({ ...OneSweepScope.fields, ...jobListOptions }),
])

export type JobFilter = typeof JobFilter.Type

export const JobList = Schema.Struct({
  jobs: Schema.Array(Job),
  sweep: Schema.Option(SweepSummary),
  counts: StatusCounts,
})

export type JobList = typeof JobList.Type

// A job's solution file is named after its ref, so a ref must be a safe relative path:
// slug segments joined by "/", like `<sweepId>/<inputHash>` or a UUID.
export const JobRefString = Schema.String.check(
  Schema.isPattern(/^[A-Za-z0-9][A-Za-z0-9._-]*(\/[A-Za-z0-9][A-Za-z0-9._-]*)*$/u, {
    message:
      'Job ref must be slug segments joined by "/" (letters, digits, ".", "_", "-"; each segment starting with a letter or digit)',
  }),
)

// The refs of the source jobs a job reads, by data source name: only those its heuristic needs
// that exist for its instance. The pool resolves them to rows when the job starts.
export const JobSourceRefs = Schema.Struct(Record.map(DATA_SOURCES, () => Schema.optionalKey(JobRefString)))

export type JobSourceRefs = typeof JobSourceRefs.Type

// One MPS solve to run. The path is absolute, since the server runs from another directory.
export const JobRequest = Schema.Struct({
  path: ModelPath,
  parameters: Parameters.pipe(Schema.withDecodingDefault(Effect.succeed({}))),
  ref: Schema.optionalKey(JobRefString),
  sweepId: Schema.optionalKey(Schema.String),
  instance: Schema.optionalKey(Schema.String),
  sourceRefs: Schema.optionalKey(JobSourceRefs),
})

export type JobRequest = typeof JobRequest.Encoded
export type DecodedJobRequest = typeof JobRequest.Type

export const SubmittedJobs = Schema.Struct({ refs: Schema.Array(Schema.String) })

export type SubmittedJobs = typeof SubmittedJobs.Type
