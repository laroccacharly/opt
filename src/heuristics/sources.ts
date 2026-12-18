import { Effect, Option } from "effect"

import { DATA_SOURCES, type DataSourceName } from "#shared/constants"

import { SourceJobMissingError, SourceJobNoSolutionError, SourceSolutionLengthError } from "../errors.ts"
import type { SolveContext, SourceResult } from "../solve/solve-context.ts"

// A source result that holds a solution vector.
export interface SourceSolution extends Omit<SourceResult, "colValues"> {
  readonly colValues: Float64Array
}

const requireSource = (
  context: SolveContext,
  name: DataSourceName,
): Effect.Effect<SourceResult, SourceJobMissingError> => {
  const source = context.sources[name]
  if (source === undefined) {
    return Effect.fail(new SourceJobMissingError({ source: name, sourceSweepId: DATA_SOURCES[name] }))
  }
  return Effect.succeed(source)
}

const requireSolution = (
  name: DataSourceName,
  source: SourceResult,
): Effect.Effect<SourceSolution, SourceJobNoSolutionError> =>
  Option.match(source.colValues, {
    onNone: () =>
      Effect.fail(
        new SourceJobNoSolutionError({
          source: name,
          ref: source.row.ref,
          status: source.row.status,
          solveStatus: source.row.solveStatus,
        }),
      ),
    onSome: (colValues) => Effect.succeed({ ...source, colValues }),
  })

// A solution must have one value per column of the loaded model.
export const checkSolutionLength = (
  source: SourceSolution,
  integrality: Int32Array,
): Effect.Effect<void, SourceSolutionLengthError> => {
  if (source.colValues.length === integrality.length) {
    return Effect.void
  }
  return Effect.fail(
    new SourceSolutionLengthError({
      ref: source.row.ref,
      expected: integrality.length,
      actual: source.colValues.length,
    }),
  )
}

// The solution of the job's source `name`; a heuristic never computes a source's data itself.
export const sourceSolution = (
  context: SolveContext,
  name: DataSourceName,
): Effect.Effect<SourceSolution, SourceJobMissingError | SourceJobNoSolutionError> =>
  requireSource(context, name).pipe(Effect.flatMap((source) => requireSolution(name, source)))
