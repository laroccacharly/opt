import { Effect, Option } from "effect"

import type { DataSourceName } from "#shared/constants"
import type { DecodedParameters } from "#shared/parameters"

import { type FixColumnsError, type NativeSolveError, SourceJobNoReducedCostsError } from "../errors.ts"
import { fixColumnsToZero, readIntegrality } from "../solve/steps.ts"
import type { SolveContext } from "../solve/solve-context.ts"
import type { Heuristic } from "./heuristic.ts"
import { type Selection, selectColumns, zeroIntegerColumns } from "./column-selection.ts"
import { type SourceSolution, checkSolutionLength, sourceSolution } from "./sources.ts"

// lp-rank needs reduced costs, which only an LP solve saves.
const selectionFor = (
  parameters: DecodedParameters,
  lp: SourceSolution,
): Effect.Effect<Selection, SourceJobNoReducedCostsError> => {
  if (parameters.selection !== "lp-rank") {
    return Effect.succeed({ rule: "random", seed: parameters.seed })
  }
  return Option.match(lp.reducedCosts, {
    onNone: () => Effect.fail(new SourceJobNoReducedCostsError({ ref: lp.row.ref })),
    onSome: (reducedCosts) => Effect.succeed({ rule: "lp-rank", colValues: lp.colValues, reducedCosts }),
  })
}

const fixSelectedZeros = Effect.fn("heuristics.relax-and-fix.fixSelectedZeros")(function* (
  context: SolveContext,
  colValues: Float64Array,
  integrality: Int32Array,
  selection: Selection,
): Effect.fn.Return<void, FixColumnsError> {
  const zeros = zeroIntegerColumns(colValues, integrality)
  const fixed = yield* selectColumns(zeros, context.parameters.fixingRatio, selection)
  yield* fixColumnsToZero(context, fixed)
  context.metrics.numZero = Option.some(zeros.length)
  context.metrics.numFixed = Option.some(fixed.length)
})

// Fixes some of the integer columns the `lp` source's relaxation leaves at zero, so the main
// solve is the restricted MIP: a seeded sample, or the top of the LP ranking. The LP metrics
// stay the source job's own.
export class RelaxAndFix implements Heuristic {
  readonly needs: ReadonlyArray<DataSourceName> = ["lp"]

  readonly presolve = Effect.fn("RelaxAndFix.presolve")(function* (
    context: SolveContext,
  ): Effect.fn.Return<void, NativeSolveError> {
    const lp = yield* sourceSolution(context, "lp")
    const integrality = yield* readIntegrality(context)
    yield* checkSolutionLength(lp, integrality)
    const selection = yield* selectionFor(context.parameters, lp)
    yield* fixSelectedZeros(context, lp.colValues, integrality, selection)
  })
}
