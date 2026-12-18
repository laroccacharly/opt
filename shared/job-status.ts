import { Schema } from "effect"

// Where a job is in its life, from submission to its outcome.
export const JobStatus = Schema.Literals(["queued", "running", "done", "failed", "cancelled"])

export type JobStatus = typeof JobStatus.Type

export const jobStatuses: ReadonlyArray<JobStatus> = JobStatus.literals

export const StatusCounts = Schema.Struct({
  queued: Schema.Int,
  running: Schema.Int,
  done: Schema.Int,
  failed: Schema.Int,
  cancelled: Schema.Int,
})

export type StatusCounts = typeof StatusCounts.Type
