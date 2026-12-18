import { Effect, Match, Option } from "effect"

import type { FixColumnsError, ModelLoadError, ModelPassError, StartSolutionError } from "../errors.ts"
import * as Highs from "../ffi/highs.ts"
import { passCscModel, readModelFile } from "../ffi/load.ts"
import type { SolveContext } from "./solve-context.ts"

const loadFromSource = (context: SolveContext): Effect.Effect<number, ModelLoadError | ModelPassError> =>
  Match.value(context.model).pipe(
    Match.when({ kind: "mps" }, ({ path }) => readModelFile(context.handle, path)),
    Match.when({ kind: "csc" }, ({ matrix }) => passCscModel(context.handle, matrix)),
    Match.exhaustive,
  )

// Gets the model into HiGHS, from a file or the caller's arrays, and records how long it took.
export const loadModel = (context: SolveContext): Effect.Effect<void, ModelLoadError | ModelPassError> =>
  loadFromSource(context).pipe(
    Effect.map((seconds) => {
      context.metrics.loadTimeSec = Option.some(seconds)
    }),
  )

// The HiGHS variable type of each column.
export const readIntegrality = (context: SolveContext): Effect.Effect<Int32Array> =>
  Highs.readIntegrality(context.handle)

// A starting solution for the main solve, one value per column; HiGHS keeps it as its first
// incumbent when it is feasible.
export const setStartSolution = (context: SolveContext, colValues: Float64Array): Effect.Effect<void, StartSolutionError> =>
  Highs.setStartSolution(context.handle, colValues)

// `columns` holds ascending, distinct column indices.
export const fixColumnsToZero = (context: SolveContext, columns: Int32Array): Effect.Effect<void, FixColumnsError> =>
  Highs.fixColumnsToZero(context.handle, columns)
