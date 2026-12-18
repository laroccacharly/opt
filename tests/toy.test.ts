import { describe, expect } from "bun:test"
import { Array, Effect, Option, type Scope } from "effect"

import { NativeSolver, type Solution, highsVersion, solveMps } from "../src/solve/index.ts"
import { effectTest } from "./run.ts"
import { missingLibPath, missingMpsPath, toyLpPath, toyMipPath } from "./paths.ts"


type SolveEffect<E> = Effect.Effect<Solution, E, NativeSolver | Scope.Scope>

const metricsOf = <E>(solve: SolveEffect<E>) => solve.pipe(Effect.map((solution) => solution.metrics))
const mpsMetrics = (...args: Parameters<typeof solveMps>) => metricsOf(solveMps(...args))

describe("NativeSolver", () => {
  effectTest("reports HiGHS v1.16.1", function* () {
    expect(yield* highsVersion).toBe("1.16.1")
  })

  effectTest("solves toy-lp.mps to optimality with default options", function* () {
    const metrics = yield* mpsMetrics(toyLpPath)

    expect(metrics.solveStatus).toEqual(Option.some("optimal"))
    expect(metrics.optimal).toEqual(Option.some(true))
    expect(metrics.hasSolution).toEqual(Option.some(true))
    expect(Option.getOrThrow(metrics.objectiveValue)).toBeCloseTo(-11)
    expect(metrics.dualBound).toEqual(Option.none())
    expect(metrics.mipGap).toEqual(Option.none())
    expect(metrics.mipNodeCount).toEqual(Option.none())
  })

  effectTest("lends the column values of the final solution", function* () {
    const [lp, mip] = yield* Effect.all(
      [
        solveMps(toyLpPath).pipe(
          Effect.map(({ colValues }) => colValues.pipe(Option.getOrElse(() => new Float64Array(0)), Array.fromIterable)),
        ),
        solveMps(toyMipPath).pipe(
          Effect.map(({ colValues }) => colValues.pipe(Option.getOrElse(() => new Float64Array(0)), Array.fromIterable)),
        ),
      ],
      { concurrency: 1 },
    )

    expect(lp).toEqual([3, 1])
    expect(Array.map(mip, (value) => value + 0)).toEqual([2, 0])
  })

  effectTest("solves a MIP with dualBound and supports LP relaxation via relax", function* () {
    const [mip, relaxed] = yield* Effect.all([mpsMetrics(toyMipPath), mpsMetrics(toyMipPath, { relax: true })], {
      concurrency: 1,
    })

    expect(mip.solveStatus).toEqual(Option.some("optimal"))
    expect(mip.optimal).toEqual(Option.some(true))
    expect(mip.hasSolution).toEqual(Option.some(true))
    expect(Option.getOrThrow(mip.objectiveValue)).toBeCloseTo(-6)
    expect(Option.getOrThrow(mip.dualBound)).toBeCloseTo(-6)
    expect(Option.getOrThrow(mip.mipGap)).toBeCloseTo(0)
    expect(Option.getOrThrow(mip.mipNodeCount)).toBeGreaterThanOrEqual(0)

    expect(relaxed.solveStatus).toEqual(Option.some("optimal"))
    expect(relaxed.optimal).toEqual(Option.some(true))
    expect(relaxed.hasSolution).toEqual(Option.some(true))
    expect(Option.getOrThrow(relaxed.objectiveValue)).toBeCloseTo(-7)
    expect(relaxed.dualBound).toEqual(Option.none())
    expect(relaxed.mipGap).toEqual(Option.none())
    expect(relaxed.mipNodeCount).toEqual(Option.none())
  })

  effectTest("fails with ModelLoadError when the .mps file does not exist", function* () {
    const error = yield* Effect.flip(mpsMetrics(missingMpsPath))

    expect(error._tag).toBe("ModelLoadError")
  })

  effectTest("rejects invalid options and NUL paths before calling native code", function* () {
    const [badThreads, badLimit, badGap, badPath] = yield* Effect.all(
      [
        Effect.flip(mpsMetrics(toyLpPath, { threads: 1.5, timeLimitSec: 10 })),
        Effect.flip(mpsMetrics(toyLpPath, { timeLimitSec: -1 })),
        Effect.flip(mpsMetrics(toyLpPath, { mipRelGap: -0.1 })),
        Effect.flip(mpsMetrics(`${toyLpPath}\0extra`, { timeLimitSec: 10 })),
      ],
      { concurrency: 1 },
    )

    expect(badThreads._tag).toBe("InvalidSolveArgumentError")
    expect(badLimit._tag).toBe("InvalidSolveArgumentError")
    expect(badGap._tag).toBe("InvalidSolveArgumentError")
    expect(badPath._tag).toBe("InvalidSolveArgumentError")
  })

  effectTest("fails at layer construction when libopt.so is missing", function* () {
    const error = yield* Effect.flip(
      mpsMetrics(toyLpPath, { timeLimitSec: 10 }).pipe(
        Effect.scoped,
        Effect.provide(NativeSolver.layer(missingLibPath)),
      ),
    )

    expect(error._tag).toBe("NativeLibraryNotCompiledError")
  })
})
