import { Option, Result } from "effect"

import type { Metrics } from "#shared/metrics"

import { HighsModelError } from "../errors.ts"
import { INT_INDEX, MODEL_STATUS, OBJECTIVE_SENSE, SCALAR_INDEX, SOLUTION_STATUS } from "./abi.ts"

const scalarAt = (scalars: Float64Array, index: number): number => scalars[index] ?? Number.NaN

const intAt = (ints: Int32Array, index: number): number => ints[index] ?? -1

const toOptionalFinite = (value: number): Option.Option<number> => {
  if (Number.isFinite(value)) {
    return Option.some(value)
  }
  return Option.none()
}

const toFiniteOrZero = (value: number): number => {
  if (Number.isFinite(value)) {
    return value
  }
  return 0
}

const toOptionalNonNegativeInt = (value: number): Option.Option<number> => {
  if (Number.isSafeInteger(value) && value >= 0) {
    return Option.some(value)
  }
  return Option.none()
}

const toObjectiveSense = (value: number): Metrics["objectiveSense"] =>
  Option.fromUndefinedOr(OBJECTIVE_SENSE[value as keyof typeof OBJECTIVE_SENSE])

// What `opt_run` reports about one run of HiGHS.
export type HighsMetrics = Pick<
  Metrics,
  | "solveStatus"
  | "optimal"
  | "hasSolution"
  | "objectiveValue"
  | "objectiveSense"
  | "dualBound"
  | "mipGap"
  | "mipNodeCount"
  | "runtimeSec"
>

export const decodeRunOutput = (
  scalars: Float64Array,
  ints: Int32Array,
): Result.Result<HighsMetrics, HighsModelError> => {
  const entry = MODEL_STATUS[intAt(ints, INT_INDEX.modelStatus)]
  if (entry?.kind === "error") {
    return Result.fail(new HighsModelError({ status: entry.status }))
  }

  const status = entry?.status ?? "unknown"
  const primalStatus = intAt(ints, INT_INDEX.primalStatus)
  return Result.succeed({
    solveStatus: Option.some(status),
    optimal: Option.some(status === "optimal"),
    hasSolution: Option.some(primalStatus === SOLUTION_STATUS.feasible),
    objectiveValue: toOptionalFinite(scalarAt(scalars, SCALAR_INDEX.objective)),
    objectiveSense: toObjectiveSense(intAt(ints, INT_INDEX.objectiveSense)),
    dualBound: toOptionalFinite(scalarAt(scalars, SCALAR_INDEX.dualBound)),
    mipGap: toOptionalFinite(scalarAt(scalars, SCALAR_INDEX.mipGap)),
    mipNodeCount: toOptionalNonNegativeInt(scalarAt(scalars, SCALAR_INDEX.mipNodeCount)),
    runtimeSec: Option.some(toFiniteOrZero(scalarAt(scalars, SCALAR_INDEX.runtime))),
  })
}
