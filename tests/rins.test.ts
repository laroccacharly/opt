import { describe, expect, it } from "bun:test"
import { Effect, Option } from "effect"

import { agreeingZeroColumns } from "../src/heuristics/column-selection.ts"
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

// The trap's relaxation: a = 1, b = 0, c = 2/3.
const trapLp = makeSource(Option.some(new Float64Array([1, 0, 2 / 3])))

// The knapsack's relaxation: a = 1, b = 0.5, c = d = 0.
const knapsackLp = makeSource(Option.some(new Float64Array([1, 0.5, 0, 0])))

const solveRins = (model: typeof trap, lp: ReturnType<typeof makeSource>, incumbent: Float64Array) =>
  solveCsc(model, { heuristic: "rins" }, { lp, incumbent: makeIncumbent(Option.some(incumbent)) }).pipe(
    Effect.map(({ metrics, colValues }) => ({
      metrics,
      values: Array.from(Option.getOrElse(colValues, () => new Float64Array(0))),
    })),
  )

describe("rins", () => {
  it("keeps the relaxation's zero columns the incumbent also leaves at zero", () => {
    const zeros = Int32Array.from([0, 2, 3, 5])
    const incumbent = new Float64Array([0, 1, 1, 1e-9, 0, 0])

    expect(Array.from(agreeingZeroColumns(zeros, incumbent))).toEqual([0, 3, 5])
  })

  effectTest("fixes the columns both sources leave at zero and solves the restricted MIP", function* () {
    // c and d are the LP's zeros; the incumbent a = b = 0, c = 1 agrees on d only.
    const { metrics, values } = yield* solveRins(knapsack, knapsackLp, new Float64Array([0, 0, 1, 0]))

    expect(metrics.numZero).toEqual(Option.some(2))
    expect(metrics.numFixed).toEqual(Option.some(1))
    expect(metrics.solveStatus).toEqual(Option.some("optimal"))
    expect(Option.getOrThrow(metrics.objectiveValue)).toBeCloseTo(-5)
    expect(values[3]).toBeCloseTo(0)
  })

  effectTest("fixes nothing where the incumbent leaves the LP's zeros", function* () {
    // b is the LP's only zero; the incumbent a = b = 1 is the optimum, so nothing is fixed.
    const disagree = yield* solveRins(trap, trapLp, new Float64Array([1, 1, 0]))
    // The incumbent a = 1 agrees on b, which costs the optimum.
    const agree = yield* solveRins(trap, trapLp, new Float64Array([1, 0, 0]))

    expect(disagree.metrics.numFixed).toEqual(Option.some(0))
    expect(Option.getOrThrow(disagree.metrics.objectiveValue)).toBeCloseTo(-9)
    expect(agree.metrics.numFixed).toEqual(Option.some(1))
    expect(Option.getOrThrow(agree.metrics.objectiveValue)).toBeCloseTo(-6)
  })

  effectTest("fails without an incumbent source or with one that has no solution", function* () {
    const missing = yield* Effect.flip(solveCsc(trap, { heuristic: "rins" }, { lp: trapLp }))
    expect(missing._tag).toBe("SourceJobMissingError")
    expect(missing.message).toContain("miplib-first-feasible")

    const noSolution = yield* Effect.flip(
      solveCsc(trap, { heuristic: "rins" }, { lp: trapLp, incumbent: makeIncumbent(Option.none()) }),
    )
    expect(noSolution._tag).toBe("SourceJobNoSolutionError")
  })

  effectTest("fails on an incumbent with the wrong column count", function* () {
    const error = yield* Effect.flip(solveRins(trap, trapLp, new Float64Array([1, 0])))
    expect(error._tag).toBe("SourceSolutionLengthError")
  })
})
