import { describe, expect } from "bun:test"
import { Effect, Option } from "effect"

import { solveCsc } from "../src/solve/index.ts"
import { knapsack, makeSource, trap } from "./heuristic-fixtures.ts"
import { effectTest } from "./run.ts"

// What the "incumbent" source job of a first-feasible sweep hands over.
const makeIncumbent = (colValues: Option.Option<Float64Array>) =>
  makeSource(colValues, {
    ref: "miplib-first-feasible/job",
    sweepId: Option.some("miplib-first-feasible"),
    relax: Option.some(false),
    maxImprovingSols: Option.some(1),
    solveStatus: Option.some("solution_limit"),
    optimal: Option.some(false),
  })

const solveRandomLns = (model: typeof trap, incumbent: Float64Array, fixingRatio: number, seed = 0) =>
  solveCsc(
    model,
    { heuristic: "random-lns", fixingRatio, seed },
    { incumbent: makeIncumbent(Option.some(incumbent)) },
  ).pipe(
    Effect.map(({ metrics, colValues }) => ({
      metrics,
      values: Array.from(Option.getOrElse(colValues, () => new Float64Array(0))),
    })),
  )

describe("random-lns", () => {
  effectTest("fixes the ratio of the incumbent's zero columns to zero", function* () {
    // The incumbent c = 1 leaves a, b and d at zero; 2 of those 3 are fixed.
    // The incumbent's objective is -3; the free columns can only improve on it.
    const { metrics } = yield* solveRandomLns(knapsack, new Float64Array([0, 0, 1, 0]), 0.67)

    expect(metrics.numZero).toEqual(Option.some(3))
    expect(metrics.numFixed).toEqual(Option.some(2))
    expect(metrics.hasSolution).toEqual(Option.some(true))
    expect(Option.getOrThrow(metrics.objectiveValue)).toBeLessThanOrEqual(-3)
  })

  effectTest("keeps the incumbent when every zero is fixed, and finds the optimum when none is", function* () {
    // The incumbent a = 1 leaves b and c at zero.
    const incumbent = new Float64Array([1, 0, 0])
    const all = yield* solveRandomLns(trap, incumbent, 1)
    const none = yield* solveRandomLns(trap, incumbent, 0)

    expect(all.metrics.numFixed).toEqual(Option.some(2))
    expect(Option.getOrThrow(all.metrics.objectiveValue)).toBeCloseTo(-6)
    expect(none.metrics.numFixed).toEqual(Option.some(0))
    expect(Option.getOrThrow(none.metrics.objectiveValue)).toBeCloseTo(-9)
  })

  effectTest("fails without an incumbent source or with the wrong column count", function* () {
    const missing = yield* Effect.flip(solveCsc(trap, { heuristic: "random-lns" }, {}))
    expect(missing._tag).toBe("SourceJobMissingError")

    const wrongLength = yield* Effect.flip(solveRandomLns(trap, new Float64Array([1, 0]), 0.8))
    expect(wrongLength._tag).toBe("SourceSolutionLengthError")
  })
})
