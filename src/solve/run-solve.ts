import { Duration, Effect, Option, type Scope } from "effect"

import type { DecodedParameters } from "#shared/parameters"

import type { NativeSolveError } from "../errors.ts"
import type { NativeLib } from "../ffi/abi.ts"
import { runHighs } from "../ffi/highs.ts"
import { heuristicFor } from "../heuristics/registry.ts"
import type { SolveMetrics } from "./metrics.ts"
import { applyHighsOptions } from "./options.ts"
import { type ModelInput, type SolveContext, type SolveSources, makeSolveContext } from "./solve-context.ts"
import { loadModel } from "./steps.ts"

// `metrics` holds what the solve learned. `colValues` and `reducedCosts` are views of HiGHS's
// own memory, not copies: valid only until the scope the solve ran in closes. None when the solve
// found no feasible solution; `reducedCosts` is also none for a MIP solve, which has no duals.
export interface Solution {
  readonly metrics: SolveMetrics
  readonly colValues: Option.Option<Float64Array>
  readonly reducedCosts: Option.Option<Float64Array>
}

const runPresolveHook = (context: SolveContext) =>
  heuristicFor(context.parameters)
    .presolve(context)
    .pipe(
      Effect.timed,
      Effect.map(([duration]) => {
        context.metrics.presolveTimeSec = duration.pipe(Duration.toSeconds, Option.some)
      }),
    )

const runMainSolve = (context: SolveContext) =>
  runHighs(context.handle).pipe(
    Effect.map((run) => {
      Object.assign(context.metrics, run.metrics)
      return run
    }),
  )

// Only the HiGHS parameters reach HiGHS as options; the heuristic's hooks run around the main
// solve, and the worker reads the other parameters.
export const runSolve = Effect.fn("solve.run-solve.runSolve")(function* (
  lib: NativeLib,
  parameters: DecodedParameters,
  model: ModelInput,
  sources: SolveSources,
): Effect.fn.Return<Solution, NativeSolveError, Scope.Scope> {
  const context = yield* makeSolveContext(lib, parameters, model, sources)
  yield* applyHighsOptions(context, "beforeLoad")
  yield* loadModel(context)
  yield* applyHighsOptions(context, "afterLoad")
  yield* runPresolveHook(context)
  const { colValues, reducedCosts } = yield* runMainSolve(context)
  return { metrics: context.metrics, colValues, reducedCosts }
})
