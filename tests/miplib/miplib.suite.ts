import { describe, expect } from "bun:test"
import { Array, DateTime, Effect, Option, String } from "effect"

import { solveMps } from "../../src/solve/index.ts"
import { MIPLIB_BENCHMARK_INSTANCE_COUNT } from "../../src/constants.ts"
import {
  type MiplibSolution,
  listMiplibInstances,
  loadMiplibSolutions,
  resolveMiplibInstancePath,
  setupMiplib,
} from "../../src/miplib/index.ts"
import { submitAndWait } from "./server.ts"
import { DEFAULT_RELATIVE_TOLERANCE, relativeError } from "./summary.ts"
import { effectTest } from "../run.ts"
import { valueOf } from "../option.ts"

const OPTIMAL_INSTANCES = ["sp150x300d", "p200x1188c", "drayage-100-23"] as const
const INFEASIBLE_INSTANCE = "neos859080"
const SOLVE_TIME_LIMIT_SEC = 10
const JOB_TIME_LIMIT_SEC = 20


const expectMatchesReference = (actual: Option.Option<number>, expected?: MiplibSolution) => {
  expect(expected?.status).toBe("opt")
  const ref = valueOf(expected?.objective)
  expect(relativeError(Option.getOrThrow(actual), ref)).toBeLessThan(DEFAULT_RELATIVE_TOLERANCE)
}

describe("MIPLIB 2017 benchmark", () => {
  effectTest("sets up benchmark data if needed and skips redundant setup", function* () {
    const result = yield* Effect.gen(function* () {
      yield* setupMiplib
      const secondSetup = yield* setupMiplib
      const instances = yield* listMiplibInstances
      const solutions = yield* loadMiplibSolutions
      return { secondSetup, instances, solutions }
    })

    expect(result.secondSetup.skipped).toBe(true)
    expect(result.secondSetup.instanceCount).toBe(MIPLIB_BENCHMARK_INSTANCE_COUNT)
    expect(result.instances.length).toBe(MIPLIB_BENCHMARK_INSTANCE_COUNT)
    expect(result.solutions.size).toBeGreaterThan(MIPLIB_BENCHMARK_INSTANCE_COUNT)
  })

  effectTest("solves gzipped MIPLIB instances directly via NativeSolver", function* () {
    const result = yield* Effect.gen(function* () {
      const solutions = yield* loadMiplibSolutions
      const optPath = yield* resolveMiplibInstancePath("sp150x300d")
      const infPath = yield* resolveMiplibInstancePath(INFEASIBLE_INSTANCE)
      const { metrics: optMetrics } = yield* solveMps(optPath, {
        threads: 1,
        timeLimitSec: SOLVE_TIME_LIMIT_SEC,
      })
      const { metrics: infMetrics } = yield* solveMps(infPath, {
        threads: 1,
        timeLimitSec: SOLVE_TIME_LIMIT_SEC,
      })
      return {
        expectedOpt: solutions.get("sp150x300d"),
        expectedInf: solutions.get(INFEASIBLE_INSTANCE),
        optMetrics,
        infMetrics,
      }
    }).pipe(Effect.scoped)

    expect(result.optMetrics.solveStatus).toEqual(Option.some("optimal"))
    expect(result.optMetrics.optimal).toEqual(Option.some(true))
    expect(result.optMetrics.hasSolution).toEqual(Option.some(true))
    expect(Option.getOrThrow(result.optMetrics.mipGap)).toBeLessThanOrEqual(DEFAULT_RELATIVE_TOLERANCE)
    expect(Option.getOrThrow(result.optMetrics.mipNodeCount)).toBeGreaterThanOrEqual(0)
    expectMatchesReference(result.optMetrics.objectiveValue, result.expectedOpt)

    expect(result.expectedInf?.status).toBe("inf")
    expect(result.infMetrics.solveStatus).toEqual(Option.some("infeasible"))
    expect(result.infMetrics.optimal).toEqual(Option.some(false))
    expect(result.infMetrics.hasSolution).toEqual(Option.some(false))
    expect(result.infMetrics.objectiveValue).toEqual(Option.none())
    expect(result.infMetrics.mipGap).toEqual(Option.none())
  })

  effectTest("solves multiple MIPLIB instances concurrently through the opt server", function* () {
    const names = [...OPTIMAL_INSTANCES, INFEASIBLE_INSTANCE]
    const startedAt = yield* DateTime.now
    const sweepId = `miplib-suite-${startedAt.pipe(DateTime.formatIso, String.replaceAll(":", "-"))}`

    const result = yield* Effect.gen(function* () {
      const solutions = yield* loadMiplibSolutions
      const jobs = yield* Effect.forEach(
        names,
        (name) =>
          resolveMiplibInstancePath(name).pipe(
            Effect.map((path) => ({
              path,
              ref: `miplib-${sweepId}-${name}`,
              instance: name,
              parameters: {
                threads: 1,
                timeLimitSec: SOLVE_TIME_LIMIT_SEC,
                jobTimeLimitSec: JOB_TIME_LIMIT_SEC,
              },
            })),
          ),
        { concurrency: 1 },
      )
      const rows = yield* submitAndWait(sweepId, jobs)
      return { solutions, rows }
    })

    expect(result.rows).toHaveLength(names.length)
    const rowByInstance = new Map(
      Array.map(result.rows, (row) => [Option.getOrElse(row.instance, () => ""), row] as const),
    )

    for (const name of OPTIMAL_INSTANCES) {
      const row = rowByInstance.get(name)
      if (row === undefined) {
        throw new Error(`Expected row for ${name}`)
      }
      expect(row.error).toEqual(Option.none())
      expect(row.status).toBe("done")
      expect(row.solveStatus).toEqual(Option.some("optimal"))
      expect(row.hasSolution).toEqual(Option.some(true))
      expect(Option.isSome(row.dualBound)).toBe(true)
      expect(Option.getOrThrow(row.mipGap)).toBeLessThanOrEqual(DEFAULT_RELATIVE_TOLERANCE)
      expect(Option.getOrThrow(row.loadTimeSec)).toBeGreaterThanOrEqual(0)
      expect(Option.getOrThrow(row.runtimeSec)).toBeGreaterThanOrEqual(0)
      expect(Option.getOrThrow(row.mipNodeCount)).toBeGreaterThanOrEqual(0)
      expectMatchesReference(row.objectiveValue, result.solutions.get(name))
    }

    const infeasibleRow = rowByInstance.get(INFEASIBLE_INSTANCE)
    if (infeasibleRow === undefined) {
      throw new Error(`Expected row for ${INFEASIBLE_INSTANCE}`)
    }
    expect(infeasibleRow.error).toEqual(Option.none())
    expect(infeasibleRow.status).toBe("done")
    expect(infeasibleRow.solveStatus).toEqual(Option.some("infeasible"))
    expect(infeasibleRow.hasSolution).toEqual(Option.some(false))
    expect(infeasibleRow.objectiveValue).toEqual(Option.none())
    expect(infeasibleRow.mipGap).toEqual(Option.none())
    expect(Option.getOrThrow(infeasibleRow.loadTimeSec)).toBeGreaterThanOrEqual(0)
    expect(Option.getOrThrow(infeasibleRow.runtimeSec)).toBeGreaterThanOrEqual(0)
  })
})
