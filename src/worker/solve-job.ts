import { Duration, Effect, type FileSystem, Option, type Path, type PlatformError, Record, type Scope } from "effect"

import { sourceEntries } from "#shared/data-sources"
import type { WorkerMetrics } from "#shared/metrics"

import { ZERO_TOLERANCE } from "../constants.ts"
import { MissingJobRefError, type NativeSolveError, type SolutionFileDecodeError } from "../errors.ts"
import { Paths } from "../paths.ts"
import { type NativeSolver, type Solution, type SolveSources, type SourceResult, highsVersion, solveMps } from "../solve/index.ts"
import type { JobSources, SourceJob, WorkerRequest } from "../schema.ts"
import { type SolutionVectors, readSolutionFile, writeSolutionFile } from "./solution-file.ts"

type SaveMetrics = Pick<WorkerMetrics, "solutionSaved" | "solutionSaveSec">

// The share of variables at zero, from 0 to 1; none without a solution or variables.
const zeroRatio = (colValues: Option.Option<Float64Array>): Option.Option<number> =>
  Option.flatMap(colValues, (values) => {
    if (values.length === 0) {
      return Option.none()
    }
    const zeros = values.filter((value) => Math.abs(value) <= ZERO_TOLERANCE).length
    return Option.some(zeros / values.length)
  })

const requireRef = (request: WorkerRequest): Effect.Effect<string> => {
  if (request.ref === undefined) {
    return Effect.die(new MissingJobRefError())
  }
  return Effect.succeed(request.ref)
}

const writeSolution = Effect.fn("worker.solve-job.writeSolution")(function* (
  request: WorkerRequest,
  metrics: Solution["metrics"],
  vectors: SolutionVectors,
): Effect.fn.Return<void, PlatformError.PlatformError, NativeSolver | FileSystem.FileSystem | Path.Path | Paths> {
  const ref = yield* requireRef(request)
  const version = yield* highsVersion
  const paths = yield* Paths
  yield* writeSolutionFile(paths.solutionFilePath(ref), vectors, {
    ref,
    sweepId: Option.fromUndefinedOr(request.sweepId),
    instance: Option.fromUndefinedOr(request.instance),
    status: metrics.solveStatus,
    objective: metrics.objectiveValue,
    highsVersion: version,
  })
})

const saveSolution = (
  request: WorkerRequest,
  solution: Solution,
): Effect.Effect<SaveMetrics, PlatformError.PlatformError, NativeSolver | FileSystem.FileSystem | Path.Path | Paths> => {
  const { metrics, colValues, reducedCosts } = solution
  if (!request.parameters.writeSolution || Option.isNone(colValues)) {
    return Effect.succeed({ solutionSaved: Option.some(false), solutionSaveSec: Option.none() })
  }
  return writeSolution(request, metrics, { colValues: colValues.value, reducedCosts }).pipe(
    Effect.timed,
    Effect.map(([duration]) => ({
      solutionSaved: Option.some(true),
      solutionSaveSec: duration.pipe(Duration.toSeconds, Option.some),
    })),
  )
}

const hasSavedSolution = ({ row }: SourceJob): boolean =>
  row.status === "done" && Option.contains(row.solutionSaved, true)

// Reads the source's solution here, so the solve itself never touches the file system; a source
// without one still reaches the heuristic, which fails with a specific error.
const readSourceResult = Effect.fn("worker.solve-job.readSourceResult")(function* (
  source: SourceJob,
): Effect.fn.Return<SourceResult, SolutionFileDecodeError | PlatformError.PlatformError, FileSystem.FileSystem> {
  if (!hasSavedSolution(source)) {
    return { row: source.row, colValues: Option.none(), reducedCosts: Option.none() }
  }
  const vectors = yield* readSolutionFile(source.solutionPath)
  return { row: source.row, colValues: Option.some(vectors.colValues), reducedCosts: vectors.reducedCosts }
})

const readSources = (
  sources: JobSources,
): Effect.Effect<SolveSources, SolutionFileDecodeError | PlatformError.PlatformError, FileSystem.FileSystem> =>
  Effect.forEach(
    sourceEntries(sources),
    ([name, source]) => readSourceResult(source).pipe(Effect.map((result) => [name, result] as const)),
    { concurrency: "unbounded" },
  ).pipe(Effect.map(Record.fromEntries))

// Runs inside the caller's scope: the file is written while HiGHS still owns the values.
export const solveJob = Effect.fn("worker.solve-job.solveJob")(function* (
  request: WorkerRequest,
): Effect.fn.Return<
  WorkerMetrics,
  NativeSolveError | SolutionFileDecodeError | PlatformError.PlatformError,
  NativeSolver | FileSystem.FileSystem | Path.Path | Paths | Scope.Scope
> {
  const sources = yield* readSources(request.sources)
  const solution = yield* solveMps(request.path, request.parameters, sources)
  const saved = yield* saveSolution(request, solution)
  return { ...solution.metrics, zeroRatio: zeroRatio(solution.colValues), ...saved }
})
