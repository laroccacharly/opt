import { describe, expect, it } from "bun:test"
import { Array, Effect, Option, Order, Schema } from "effect"

import { Parameters } from "#shared/parameters"

import { type SourceResult, solveCsc } from "../src/solve/index.ts"
import { rankColumns, sampleColumns, zeroIntegerColumns } from "../src/heuristics/column-selection.ts"
import { VAR_TYPE } from "../src/schema.ts"
import { knapsack, makeSource, trap } from "./heuristic-fixtures.ts"
import { effectTest } from "./run.ts"

const decodeParameters = Schema.decodeUnknownSync(Parameters)

// The knapsack's relaxation: a = 1, b = 0.5, and c, d at zero with reduced costs 1 and 3.
const knapsackLp = makeSource(
  Option.some(new Float64Array([1, 0.5, 0, 0])),
  {},
  Option.some(new Float64Array([0, 0, 1, 3])),
)

// The trap's relaxation: b is the only zero.
const trapLp = makeSource(Option.some(new Float64Array([1, 0, 2 / 3])))

const knapsackMetrics = (parameters: Parameters, lp: SourceResult = knapsackLp) =>
  solveCsc(knapsack, parameters, { lp }).pipe(Effect.map((solution) => solution.metrics))

describe("relax-and-fix", () => {
  effectTest(
    "fixes 80% of the lp source's zero integer columns by default and solves the restricted MIP",
    function* () {
      const metrics = yield* knapsackMetrics({ heuristic: "relax-and-fix" })

      expect(metrics.solveStatus).toEqual(Option.some("optimal"))
      expect(Option.getOrThrow(metrics.objectiveValue)).toBeCloseTo(-5)
      expect(metrics.numZero).toEqual(Option.some(2))
      expect(metrics.numFixed).toEqual(Option.some(2))
      // The LP metrics are the source job's, not the heuristic's.
      expect(metrics.lpLowerBound).toEqual(Option.none())
      expect(metrics.lpTimeSec).toEqual(Option.none())
      expect(Option.getOrThrow(metrics.presolveTimeSec)).toBeGreaterThanOrEqual(0)
    },
  )

  effectTest("matches plain HiGHS when it fixes nothing", function* () {
    const [plain, unfixed] = yield* Effect.all(
      [knapsackMetrics({}), knapsackMetrics({ heuristic: "relax-and-fix", fixingRatio: 0 })],
      { concurrency: 1 },
    )

    expect(unfixed.numFixed).toEqual(Option.some(0))
    expect(Option.getOrThrow(unfixed.objectiveValue)).toBeCloseTo(Option.getOrThrow(plain.objectiveValue))
    expect(plain.numZero).toEqual(Option.none())
  })

  effectTest("solves the MIP with the fixed columns at zero, which can cost the optimum", function* () {
    const [plain, fixed] = yield* Effect.all(
      [
        solveCsc(trap, {}).pipe(Effect.map(({ metrics }) => metrics)),
        solveCsc(trap, { heuristic: "relax-and-fix" }, { lp: trapLp }).pipe(
          Effect.map(({ metrics, colValues }) => ({
            metrics,
            values: colValues.pipe(Option.getOrElse(() => new Float64Array(0)), Array.fromIterable),
          })),
        ),
      ],
      { concurrency: 1 },
    )

    expect(Option.getOrThrow(plain.objectiveValue)).toBeCloseTo(-9)
    expect(fixed.metrics.solveStatus).toEqual(Option.some("optimal"))
    expect(fixed.metrics.numZero).toEqual(Option.some(1))
    expect(fixed.metrics.numFixed).toEqual(Option.some(1))
    expect(Option.getOrThrow(fixed.metrics.objectiveValue)).toBeCloseTo(-6)
    expect(fixed.values[1]).toBeCloseTo(0)
  })

  effectTest("fails without an lp source instead of solving the relaxation itself", function* () {
    const error = yield* Effect.flip(solveCsc(trap, { heuristic: "relax-and-fix" }))
    expect(error._tag).toBe("SourceJobMissingError")
    expect(error.message).toContain("miplib-relax")
  })

  it("finds the zero integer columns, leaving continuous ones alone", () => {
    const values = new Float64Array([0, 1, 0, 1e-9, 0.5])
    const types = new Int32Array([
      VAR_TYPE.integer,
      VAR_TYPE.integer,
      VAR_TYPE.continuous,
      VAR_TYPE.integer,
      VAR_TYPE.integer,
    ])

    expect(Array.fromIterable(zeroIntegerColumns(values, types))).toEqual([0, 3])
  })

  it("samples round(ratio × count) columns, ascending, the same for the same seed", () => {
    const sample = (ratio: number, seed: number) =>
      sampleColumns(columns, ratio, seed).pipe(Effect.runSync, Array.fromIterable)
    const columns = Int32Array.from({ length: 100 }, (_, i) => i * 3)
    const drawn = sample(0.8, 7)
    const seeds = Array.makeBy(5, (seed) => sample(0.5, seed).toString())

    expect(drawn).toHaveLength(80)
    expect(drawn).toEqual(Array.sort(drawn, Order.Number))
    expect(new Set(drawn).size).toBe(80)
    expect(Array.every(drawn, (col) => col % 3 === 0)).toBe(true)
    expect(sample(0.8, 7)).toEqual(drawn)
    expect(new Set(seeds).size).toBeGreaterThan(1)
    expect(sample(1, 0)).toHaveLength(100)
    expect(sample(0, 0)).toHaveLength(0)
  })

  it("fills in the defaults of the fixing ratio, seed and selection", () => {
    expect(decodeParameters({})).toMatchObject({ fixingRatio: 0.8, seed: 0, selection: "random" })
    expect(decodeParameters({ heuristic: "relax-and-fix", selection: "lp-rank", seed: 3 })).toMatchObject({
      selection: "lp-rank",
      seed: 3,
    })
    expect(() => decodeParameters({ heuristic: "relax-and-fix", fixingRatio: 1.5 })).toThrow()
    expect(() => decodeParameters({ heuristic: "relax-and-fix", seed: -1 })).toThrow()
  })

  effectTest("fails on an lp source without a solution or with the wrong column count", function* () {
    const failed = makeSource(Option.none(), {
      status: "failed",
      hasSolution: Option.none(),
      solutionSaved: Option.none(),
    })
    const noSolution = yield* Effect.flip(solveCsc(trap, { heuristic: "relax-and-fix" }, { lp: failed }))
    expect(noSolution._tag).toBe("SourceJobNoSolutionError")

    const short = makeSource(Option.some(new Float64Array([1, 0])))
    const wrongLength = yield* Effect.flip(solveCsc(trap, { heuristic: "relax-and-fix" }, { lp: short }))
    expect(wrongLength._tag).toBe("SourceSolutionLengthError")
    expect(wrongLength.message).toContain("2 columns, expected 3")
  })

  it("ranks by |value|, then |reduced cost| descending, then index, and keeps round(ratio × count)", () => {
    const columns = Int32Array.from([0, 1, 2, 3, 4, 5])
    const values = new Float64Array([0, -1e-6, 0, 0, 0, 0])
    const reducedCosts = new Float64Array([1, 9, -4, 0, 4, 2])

    // 2 and 4 tie on |reduced cost| 4, so the index breaks it; 1 is the only one off zero.
    expect(Array.fromIterable(rankColumns(columns, 1, values, reducedCosts))).toEqual([0, 1, 2, 3, 4, 5])
    expect(Array.fromIterable(rankColumns(columns, 0.5, values, reducedCosts))).toEqual([2, 4, 5])
    expect(Array.fromIterable(rankColumns(columns, 0.4, values, reducedCosts))).toEqual([2, 4])
    expect(Array.fromIterable(rankColumns(columns, 0, values, reducedCosts))).toEqual([])
  })

  effectTest("lp-rank fixes from the lp source's reduced costs", function* () {
    // c and d are the zeros, with reduced costs 1 and 3: lp-rank at 0.5 fixes d.
    const metrics = yield* knapsackMetrics({ heuristic: "relax-and-fix", selection: "lp-rank", fixingRatio: 0.5 })

    expect(metrics.numZero).toEqual(Option.some(2))
    expect(metrics.numFixed).toEqual(Option.some(1))
    expect(Option.getOrThrow(metrics.objectiveValue)).toBeCloseTo(-5)
  })

  effectTest("lp-rank fixes the lp source's zeros with the largest reduced cost first", function* () {
    // Every column at zero; fixing one in four keeps only the one ranked first. Fixing a costs the
    // optimum (-4 with b instead of -5 with a), fixing d does not.
    const zeros = new Float64Array(4)
    const solveFromLp = (reducedCosts: Float64Array) =>
      knapsackMetrics(
        { heuristic: "relax-and-fix", selection: "lp-rank", fixingRatio: 0.25 },
        makeSource(Option.some(zeros), {}, Option.some(reducedCosts)),
      )

    const fixA = yield* solveFromLp(new Float64Array([7, 1, 1, 1]))
    const fixD = yield* solveFromLp(new Float64Array([1, 1, 1, -7]))

    expect(fixA.numFixed).toEqual(Option.some(1))
    expect(Option.getOrThrow(fixA.objectiveValue)).toBeCloseTo(-4)
    expect(Option.getOrThrow(fixD.objectiveValue)).toBeCloseTo(-5)
  })

  effectTest("lp-rank fails on an lp source without reduced costs", function* () {
    const error = yield* Effect.flip(solveCsc(trap, { heuristic: "relax-and-fix", selection: "lp-rank" }, { lp: trapLp }))
    expect(error._tag).toBe("SourceJobNoReducedCostsError")
  })
})
