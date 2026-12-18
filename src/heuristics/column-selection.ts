import { Array, Effect, Match, Order, Random, pipe } from "effect"

import { ZERO_TOLERANCE } from "../constants.ts"
import { VAR_TYPE } from "../schema.ts"

// How the columns to fix are picked, with what that rule needs.
export type Selection =
  | { readonly rule: "random"; readonly seed: number }
  | { readonly rule: "lp-rank"; readonly colValues: Float64Array; readonly reducedCosts: Float64Array }

const isIntegerType = (varType: number): boolean =>
  varType === VAR_TYPE.integer || varType === VAR_TYPE.implicitInteger

// The integer columns the relaxation leaves at zero: the ones relax-and-fix may fix.
export const zeroIntegerColumns = (colValues: Float64Array, integrality: Int32Array): Int32Array => {
  const columns: number[] = []
  colValues.forEach((value, col) => {
    if (isIntegerType(integrality[col] ?? VAR_TYPE.continuous) && Math.abs(value) <= ZERO_TOLERANCE) {
      columns.push(col)
    }
  })
  return Int32Array.from(columns)
}

// The zero integer columns of the relaxation that the incumbent also leaves at zero: the ones
// RINS fixes.
export const agreeingZeroColumns = (zeros: Int32Array, incumbent: Float64Array): Int32Array =>
  zeros.filter((col) => Math.abs(incumbent[col] ?? Number.POSITIVE_INFINITY) <= ZERO_TOLERANCE)

const sampleSize = (count: number, ratio: number): number => Math.min(count, Math.round(ratio * count))

// HiGHS wants a column set in ascending order.
const ascending = (columns: Iterable<number>): Int32Array => Int32Array.from(columns).sort()

// `round(ratio × count)` of the columns, drawn from the seed. The same seed draws the same
// sample on every machine.
export const sampleColumns = (columns: Int32Array, ratio: number, seed: number): Effect.Effect<Int32Array> =>
  Random.shuffle(columns).pipe(
    Effect.map((shuffled) => ascending(Array.take(shuffled, sampleSize(columns.length, ratio)))),
    Random.withSeed(seed),
  )

// Closest to zero first, then the largest reduced cost, the column the LP pays most to move off
// zero, then the column index. Absolute values, so the rule holds for either objective sense and
// for columns whose zero is an upper bound.
const lpRankOrder = (colValues: Float64Array, reducedCosts: Float64Array): Order.Order<number> =>
  Order.combineAll([
    Order.mapInput(Order.Number, (col: number) => Math.abs(colValues[col] ?? 0)),
    Order.mapInput(Order.flip(Order.Number), (col: number) => Math.abs(reducedCosts[col] ?? 0)),
    Order.Number,
  ])

// The first `round(ratio × count)` columns by LP rank: the same columns on every run.
export const rankColumns = (
  columns: Int32Array,
  ratio: number,
  colValues: Float64Array,
  reducedCosts: Float64Array,
): Int32Array =>
  pipe(
    Array.fromIterable(columns),
    Array.sort(lpRankOrder(colValues, reducedCosts)),
    Array.take(sampleSize(columns.length, ratio)),
    ascending,
  )

export const selectColumns = (columns: Int32Array, ratio: number, selection: Selection): Effect.Effect<Int32Array> =>
  Match.value(selection).pipe(
    Match.when({ rule: "random" }, ({ seed }) => sampleColumns(columns, ratio, seed)),
    Match.when({ rule: "lp-rank" }, ({ colValues, reducedCosts }) =>
      Effect.succeed(rankColumns(columns, ratio, colValues, reducedCosts)),
    ),
    Match.exhaustive,
  )
