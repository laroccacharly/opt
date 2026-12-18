import { Effect, Option } from "effect"

import type { DataSourceName } from "#shared/constants"

import type { FixColumnsError, NativeSolveError } from "../errors.ts"
import { fixColumnsToZero, readIntegrality, setStartSolution } from "../solve/steps.ts"
import type { SolveContext } from "../solve/solve-context.ts"
import { agreeingZeroColumns, zeroIntegerColumns } from "./column-selection.ts"
import type { Heuristic } from "./heuristic.ts"
import { checkSolutionLength, sourceSolution } from "./sources.ts"

const fixAgreeingZeros = Effect.fn("heuristics.rins.fixAgreeingZeros")(function* (
  context: SolveContext,
  lp: Float64Array,
  incumbent: Float64Array,
  integrality: Int32Array,
): Effect.fn.Return<void, FixColumnsError> {
  const zeros = zeroIntegerColumns(lp, integrality)
  const fixed = agreeingZeroColumns(zeros, incumbent)
  yield* fixColumnsToZero(context, fixed)
  context.metrics.numZero = Option.some(zeros.length)
  context.metrics.numFixed = Option.some(fixed.length)
})

// Relaxation induced neighborhood search, zeros only: fixes the integer columns that both the
// `lp` source's relaxation and the `incumbent` source's solution leave at zero, so the main
// solve searches the neighborhood where they disagree, starting from the incumbent, which stays
// feasible since it is zero on every fixed column.
export class Rins implements Heuristic {
  readonly needs: ReadonlyArray<DataSourceName> = ["lp", "incumbent"]

  readonly presolve = Effect.fn("Rins.presolve")(function* (
    context: SolveContext,
  ): Effect.fn.Return<void, NativeSolveError> {
    const lp = yield* sourceSolution(context, "lp")
    const incumbent = yield* sourceSolution(context, "incumbent")
    const integrality = yield* readIntegrality(context)
    yield* checkSolutionLength(lp, integrality)
    yield* checkSolutionLength(incumbent, integrality)
    yield* fixAgreeingZeros(context, lp.colValues, incumbent.colValues, integrality)
    yield* setStartSolution(context, incumbent.colValues)
  })
}
