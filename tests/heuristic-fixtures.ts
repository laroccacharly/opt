import { Option } from "effect"

import type { Job } from "#shared/job"
import { emptyMetrics } from "#shared/metrics"

import type { SourceResult } from "../src/solve/index.ts"
import { type CscModel, VAR_TYPE } from "../src/schema.ts"

// minimize -5a - 4b - 3c - d s.t. 2a + 2b + 2c + 2d <= 3, a, b, c, d binary
// LP relaxation: a = 1, b = 0.5, c = d = 0, objective -7. MIP optimum: a = 1, objective -5.
export const knapsack: CscModel = {
  numCol: 4,
  numRow: 1,
  colCost: new Float64Array([-5, -4, -3, -1]),
  colLower: new Float64Array([0, 0, 0, 0]),
  colUpper: new Float64Array([1, 1, 1, 1]),
  rowLower: new Float64Array([-Infinity]),
  rowUpper: new Float64Array([3]),
  aStart: new Int32Array([0, 1, 2, 3]),
  aIndex: new Int32Array([0, 0, 0, 0]),
  aValue: new Float64Array([2, 2, 2, 2]),
  integrality: new Int32Array(4).fill(VAR_TYPE.integer),
}

// minimize -6a - 3b - 5c s.t. 3a + 2b + 3c <= 5, a, b, c binary
// LP relaxation: a = 1, b = 0, c = 2/3. MIP optimum: a = b = 1, objective -9; with b fixed to
// zero, a = 1, objective -6.
export const trap: CscModel = {
  numCol: 3,
  numRow: 1,
  colCost: new Float64Array([-6, -3, -5]),
  colLower: new Float64Array([0, 0, 0]),
  colUpper: new Float64Array([1, 1, 1]),
  rowLower: new Float64Array([-Infinity]),
  rowUpper: new Float64Array([5]),
  aStart: new Int32Array([0, 1, 2]),
  aIndex: new Int32Array([0, 0, 0]),
  aValue: new Float64Array([3, 2, 3]),
  integrality: new Int32Array(3).fill(VAR_TYPE.integer),
}

// What a source job hands over: the "lp" source of a relax sweep by default.
export const makeSource = (
  colValues: Option.Option<Float64Array>,
  overrides: Partial<Job> = {},
  reducedCosts: Option.Option<Float64Array> = Option.none(),
): SourceResult => ({
  colValues,
  reducedCosts,
  row: {
    id: 1,
    ref: "miplib-relax/job",
    sourceRefs: Option.none(),
    sweepId: Option.some("miplib-relax"),
    instance: Option.some("trap"),
    status: "done",
    threads: Option.some(1),
    timeLimitSec: Option.none(),
    mipRelGap: Option.none(),
    relax: Option.some(true),
    maxImprovingSols: Option.none(),
    mipHeuristicEffort: Option.none(),
    heuristic: Option.none(),
    fixingRatio: Option.none(),
    seed: Option.none(),
    selection: Option.none(),
    jobTimeLimitSec: Option.some(60),
    writeSolution: Option.some(true),
    version: Option.none(),
    startedAt: Option.some("2026-01-01T00:00:00.000Z"),
    completedAt: Option.some("2026-01-01T00:00:01.000Z"),
    ...emptyMetrics,
    solveStatus: Option.some("optimal"),
    optimal: Option.some(true),
    hasSolution: Option.some(true),
    objectiveValue: Option.some(-28 / 3),
    solutionSaved: Option.some(true),
    error: Option.none(),
    ...overrides,
  },
})
