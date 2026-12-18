import { Effect, Option } from "effect"

import type { DataSourceName } from "#shared/constants"

import type { FixColumnsError, NativeSolveError } from "../errors.ts"
import { fixColumnsToZero, readIntegrality, setStartSolution } from "../solve/steps.ts"
import type { SolveContext } from "../solve/solve-context.ts"
import { sampleColumns, zeroIntegerColumns } from "./column-selection.ts"
import type { Heuristic } from "./heuristic.ts"
import { checkSolutionLength, sourceSolution } from "./sources.ts"

const fixSampledZeros = Effect.fn("heuristics.random-lns.fixSampledZeros")(function* (
  context: SolveContext,
  incumbent: Float64Array,
  integrality: Int32Array,
): Effect.fn.Return<void, FixColumnsError> {
  const { fixingRatio, seed } = context.parameters
  const zeros = zeroIntegerColumns(incumbent, integrality)
  const fixed = yield* sampleColumns(zeros, fixingRatio, seed)
  yield* fixColumnsToZero(context, fixed)
  context.metrics.numZero = Option.some(zeros.length)
  context.metrics.numFixed = Option.some(fixed.length)
})

// Random large neighborhood search, zeros only: fixes a seeded sample, `fixingRatio`, of the
// integer columns the `incumbent` source leaves at zero, so the main solve searches the
// neighborhood of the free ones, starting from the incumbent, which stays feasible since it is
// zero on every fixed column.
export class RandomLns implements Heuristic {
  readonly needs: ReadonlyArray<DataSourceName> = ["incumbent"]

  readonly presolve = Effect.fn("RandomLns.presolve")(function* (
    context: SolveContext,
  ): Effect.fn.Return<void, NativeSolveError> {
    const incumbent = yield* sourceSolution(context, "incumbent")
    const integrality = yield* readIntegrality(context)
    yield* checkSolutionLength(incumbent, integrality)
    yield* fixSampledZeros(context, incumbent.colValues, integrality)
    yield* setStartSolution(context, incumbent.colValues)
  })
}
