import { Array, Number, Option, Order } from "effect"

import type { SweepAverage } from "#shared/comparison"

import { GEOMETRIC_MEAN_SHIFT } from "../constants.ts"

export interface Averages {
  readonly mean: Option.Option<number>
  readonly median: Option.Option<number>
  readonly shiftedGeometricMean: Option.Option<number>
  readonly p10: Option.Option<number>
  readonly p25: Option.Option<number>
  readonly p75: Option.Option<number>
  readonly p90: Option.Option<number>
}

const noAverages: Averages = {
  mean: Option.none(),
  median: Option.none(),
  shiftedGeometricMean: Option.none(),
  p10: Option.none(),
  p25: Option.none(),
  p75: Option.none(),
  p90: Option.none(),
}

const meanOf = (values: ReadonlyArray<number>) => Number.sumAll(values) / values.length

// Linear interpolation between the closest ranks, so the 50th percentile is the usual median.
const percentileOf = (sorted: ReadonlyArray<number>, fraction: number) => {
  const rank = (sorted.length - 1) * fraction
  const below = Math.floor(rank)
  const above = Math.ceil(rank)
  return sorted[below]! + (sorted[above]! - sorted[below]!) * (rank - below)
}

const shiftedGeometricMeanOf = (values: ReadonlyArray<number>): Option.Option<number> => {
  if (Array.some(values, (value) => value < 0)) {
    return Option.none()
  }
  return Option.some(
    Math.exp(meanOf(Array.map(values, (value) => Math.log(value + GEOMETRIC_MEAN_SHIFT)))) - GEOMETRIC_MEAN_SHIFT,
  )
}

export const averagesOf = (values: ReadonlyArray<number>): Averages => {
  if (values.length === 0) {
    return noAverages
  }
  const sorted = Array.sort(values, Order.Number)
  return {
    mean: Option.some(meanOf(values)),
    median: Option.some(percentileOf(sorted, 0.5)),
    shiftedGeometricMean: shiftedGeometricMeanOf(values),
    p10: Option.some(percentileOf(sorted, 0.1)),
    p25: Option.some(percentileOf(sorted, 0.25)),
    p75: Option.some(percentileOf(sorted, 0.75)),
    p90: Option.some(percentileOf(sorted, 0.9)),
  }
}

// A job without the metric, such as a failed or unfinished one, counts as missing rather than as zero.
export const sweepAverageOf = (
  sweepId: string,
  name: string,
  values: ReadonlyArray<Option.Option<number>>,
): SweepAverage => {
  const present = Array.getSomes(values)
  return {
    sweepId,
    name,
    ...averagesOf(present),
    counted: present.length,
    missing: values.length - present.length,
  }
}
