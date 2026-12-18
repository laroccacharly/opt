import { describe, expect } from "bun:test"
import { Effect, Option, type Scope } from "effect"

import { NativeSolver, type Solution, solveCsc, solveMps } from "../src/solve/index.ts"
import { type CscModel, VAR_TYPE } from "../src/schema.ts"
import { effectTest } from "./run.ts"
import { toyLpPath, toyMipPath } from "./paths.ts"


// Matches tests/toy-lp.mps:
// minimize -3x - 2y s.t. x + y <= 4, x + 3y <= 6, x <= 3, x, y >= 0
const toyLpModel: CscModel = {
  numCol: 2,
  numRow: 3,
  colCost: new Float64Array([-3, -2]),
  colLower: new Float64Array([0, 0]),
  colUpper: new Float64Array([Infinity, Infinity]),
  rowLower: new Float64Array([-Infinity, -Infinity, -Infinity]),
  rowUpper: new Float64Array([4, 6, 3]),
  aStart: new Int32Array([0, 3]),
  aIndex: new Int32Array([0, 1, 2, 0, 1]),
  aValue: new Float64Array([1, 1, 1, 1, 3]),
}

// Matches tests/toy-mip.mps:
// minimize -3x - 2y s.t. 2x + 2y <= 5, 0 <= x, y <= 2, x, y integer
const toyMipModel: CscModel = {
  numCol: 2,
  numRow: 1,
  colCost: new Float64Array([-3, -2]),
  colLower: new Float64Array([0, 0]),
  colUpper: new Float64Array([2, 2]),
  rowLower: new Float64Array([-Infinity]),
  rowUpper: new Float64Array([5]),
  aStart: new Int32Array([0, 1]),
  aIndex: new Int32Array([0, 0]),
  aValue: new Float64Array([2, 2]),
  integrality: new Int32Array([VAR_TYPE.integer, VAR_TYPE.integer]),
}

type SolveEffect<E> = Effect.Effect<Solution, E, NativeSolver | Scope.Scope>

const metricsOf = <E>(solve: SolveEffect<E>) => solve.pipe(Effect.map((solution) => solution.metrics))
const mpsMetrics = (...args: Parameters<typeof solveMps>) => metricsOf(solveMps(...args))
const cscMetrics = (...args: Parameters<typeof solveCsc>) => metricsOf(solveCsc(...args))

describe("NativeSolver.solveCsc", () => {
  effectTest("matches toy-lp.mps", function* () {
    const [mps, csc] = yield* Effect.all([mpsMetrics(toyLpPath), cscMetrics(toyLpModel)], { concurrency: 1 })

    expect(csc.solveStatus).toEqual(mps.solveStatus)
    expect(csc.optimal).toEqual(mps.optimal)
    expect(Option.getOrThrow(csc.objectiveValue)).toBeCloseTo(Option.getOrThrow(mps.objectiveValue))
    expect(csc.dualBound).toEqual(mps.dualBound)
    expect(Option.getOrThrow(csc.loadTimeSec)).toBeGreaterThanOrEqual(0)
    expect(Option.getOrThrow(mps.loadTimeSec)).toBeGreaterThanOrEqual(0)
  })

  effectTest("matches toy-mip.mps for exact MIP and LP relaxation", function* () {
    const [mpsMip, cscMip, mpsRelaxed, cscRelaxed] = yield* Effect.all(
      [
        mpsMetrics(toyMipPath),
        cscMetrics(toyMipModel),
        mpsMetrics(toyMipPath, { relax: true }),
        cscMetrics(toyMipModel, { relax: true }),
      ],
      { concurrency: 1 },
    )

    expect(cscMip.solveStatus).toEqual(mpsMip.solveStatus)
    expect(cscMip.optimal).toEqual(mpsMip.optimal)
    expect(cscMip.hasSolution).toEqual(Option.some(true))
    expect(Option.getOrThrow(cscMip.objectiveValue)).toBeCloseTo(Option.getOrThrow(mpsMip.objectiveValue))
    expect(Option.getOrThrow(cscMip.dualBound)).toBeCloseTo(Option.getOrThrow(mpsMip.dualBound))
    expect(Option.getOrThrow(cscMip.mipGap)).toBeCloseTo(0)
    expect(Option.getOrThrow(cscMip.mipNodeCount)).toBeGreaterThanOrEqual(0)

    expect(cscRelaxed.solveStatus).toEqual(mpsRelaxed.solveStatus)
    expect(cscRelaxed.optimal).toEqual(mpsRelaxed.optimal)
    expect(cscRelaxed.hasSolution).toEqual(Option.some(true))
    expect(Option.getOrThrow(cscRelaxed.objectiveValue)).toBeCloseTo(Option.getOrThrow(mpsRelaxed.objectiveValue))
    expect(cscRelaxed.dualBound).toEqual(Option.none())
    expect(cscRelaxed.mipGap).toEqual(Option.none())
    expect(cscRelaxed.mipNodeCount).toEqual(Option.none())
  })

  effectTest("supports maximize sense, objective offset, and numCol + 1 aStart", function* () {
    const metrics = yield* cscMetrics({
      ...toyLpModel,
      sense: "maximize",
      offset: 10,
      colCost: new Float64Array([3, 2]),
      aStart: new Int32Array([0, 3, 5]),
    })

    expect(metrics.solveStatus).toEqual(Option.some("optimal"))
    expect(metrics.optimal).toEqual(Option.some(true))
    expect(Option.getOrThrow(metrics.objectiveValue)).toBeCloseTo(21)
  })

  effectTest("preserves semi-continuous relaxation semantics via HiGHS solve_relaxation", function* () {
    // Semi-continuous x in {0} U [2, 5] with x >= 1: MIP optimum is 2, LP relaxation is 1.
    const semiModel: CscModel = {
      numCol: 1,
      numRow: 1,
      colCost: new Float64Array([1]),
      colLower: new Float64Array([2]),
      colUpper: new Float64Array([5]),
      rowLower: new Float64Array([1]),
      rowUpper: new Float64Array([Infinity]),
      aStart: new Int32Array([0]),
      aIndex: new Int32Array([0]),
      aValue: new Float64Array([1]),
      integrality: new Int32Array([VAR_TYPE.semiContinuous]),
    }

    const [mip, relaxed] = yield* Effect.all([cscMetrics(semiModel), cscMetrics(semiModel, { relax: true })], {
      concurrency: 1,
    })

    expect(mip.solveStatus).toEqual(Option.some("optimal"))
    expect(Option.getOrThrow(mip.objectiveValue)).toBeCloseTo(2)
    expect(relaxed.solveStatus).toEqual(Option.some("optimal"))
    expect(Option.getOrThrow(relaxed.objectiveValue)).toBeCloseTo(1)
    expect(relaxed.dualBound).toEqual(Option.none())
  })

  effectTest("fails with ModelPassError when HiGHS rejects duplicate CSC entries", function* () {
    const duplicateModel: CscModel = {
      numCol: 1,
      numRow: 1,
      colCost: new Float64Array([1]),
      colLower: new Float64Array([0]),
      colUpper: new Float64Array([1]),
      rowLower: new Float64Array([0]),
      rowUpper: new Float64Array([1]),
      aStart: new Int32Array([0]),
      aIndex: new Int32Array([0, 0]),
      aValue: new Float64Array([1, 1]),
    }

    const error = yield* Effect.flip(cscMetrics(duplicateModel))
    expect(error._tag).toBe("ModelPassError")
  })

  effectTest(
    "rejects malformed CSC arrays, invalid bounds/NaN values, and invalid options before calling native code",
    function* () {
      const [
        badLength,
        badRowIndex,
        badStart,
        badVarType,
        badCost,
        badMatrix,
        badNaNBound,
        badLowerInf,
        badUpperInf,
        badOptions,
      ] = yield* Effect.all(
        [
          Effect.flip(cscMetrics({ ...toyLpModel, colCost: new Float64Array([-3]) })),
          Effect.flip(cscMetrics({ ...toyLpModel, aIndex: new Int32Array([0, 1, 99, 0, 1]) })),
          Effect.flip(cscMetrics({ ...toyLpModel, aStart: new Int32Array([0, 6]) })),
          Effect.flip(cscMetrics({ ...toyMipModel, integrality: new Int32Array([0, 9]) })),
          Effect.flip(cscMetrics({ ...toyLpModel, colCost: new Float64Array([Number.NaN, -2]) })),
          Effect.flip(cscMetrics({ ...toyLpModel, aValue: new Float64Array([1, Number.NaN, 1, 1, 3]) })),
          Effect.flip(cscMetrics({ ...toyLpModel, colLower: new Float64Array([Number.NaN, 0]) })),
          Effect.flip(cscMetrics({ ...toyLpModel, colLower: new Float64Array([Infinity, 0]) })),
          Effect.flip(cscMetrics({ ...toyLpModel, rowUpper: new Float64Array([-Infinity, 6, 3]) })),
          Effect.flip(cscMetrics(toyLpModel, { timeLimitSec: -1 })),
        ],
        { concurrency: 1 },
      )

      expect(badLength._tag).toBe("InvalidSolveArgumentError")
      expect(badRowIndex._tag).toBe("InvalidSolveArgumentError")
      expect(badStart._tag).toBe("InvalidSolveArgumentError")
      expect(badVarType._tag).toBe("InvalidSolveArgumentError")
      expect(badCost._tag).toBe("InvalidSolveArgumentError")
      expect(badMatrix._tag).toBe("InvalidSolveArgumentError")
      expect(badNaNBound._tag).toBe("InvalidSolveArgumentError")
      expect(badLowerInf._tag).toBe("InvalidSolveArgumentError")
      expect(badUpperInf._tag).toBe("InvalidSolveArgumentError")
      expect(badOptions._tag).toBe("InvalidSolveArgumentError")
    },
  )
})
