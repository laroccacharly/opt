import { Array, Effect, Record } from "effect"
import type { SqlClient, SqlError } from "effect/sql"

import { sourceEntries } from "#shared/data-sources"
import type { DecodedJobRequest, Job, JobSourceRefs } from "#shared/job"

import { listJobsByRefs } from "../db/index.ts"
import { Paths, type PathsShape } from "../paths.ts"
import type { JobSources, SourceJob, WorkerRequest } from "../schema.ts"

const toSourceJob = (paths: PathsShape, row: Job): SourceJob => ({
  row,
  solutionPath: paths.solutionFilePath(row.ref),
})

// A ref without a row (its job was pruned) is left out, so the heuristic fails with
// `SourceJobMissingError`.
const sourcesFromRows = (paths: PathsShape, refs: JobSourceRefs, rows: ReadonlyArray<Job>): JobSources => {
  const rowsByRef = new Map(Array.map(rows, (row) => [row.ref, row]))
  return Record.fromEntries(
    Array.flatMap(sourceEntries(refs), ([name, ref]) => {
      const row = rowsByRef.get(ref)
      if (row === undefined) {
        return []
      }
      return [[name, toSourceJob(paths, row)] as const]
    }),
  )
}

// Read when the job starts rather than at insert, so a phase 2 job sees its source's outcome.
// A row that fails to decode is a bug, not a failure the pool can handle.
export const resolveSources = Effect.fn("worker.sources.resolveSources")(function* (
  request: DecodedJobRequest,
): Effect.fn.Return<WorkerRequest, SqlError.SqlError, SqlClient.SqlClient | Paths> {
  const paths = yield* Paths
  const refs = request.sourceRefs ?? {}
  const rows = yield* listJobsByRefs(Array.map(sourceEntries(refs), ([, ref]) => ref)).pipe(
    Effect.catchTag("SchemaError", Effect.die),
  )
  return { ...request, sources: sourcesFromRows(paths, refs, rows) }
})
