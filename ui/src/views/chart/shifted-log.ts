import { Array, Option, Order, Record } from "effect"

import { TARGET_TICKS } from "../../constants.ts"
import { formatValue } from "../format.ts"
import { type BarChart, type BoxSummary, type ChartBar, type YTick, extentOf } from "./bar-chart.ts"

// log(1 + v): zero stays at zero, and every value above -1 has a place.
const shift = Math.log1p

// Ticks land on round values: powers of ten first, then their 2, 3 and 5 multiples where room is left.
const TICK_MULTIPLES = [1, 2, 3, 5] as const
const MIN_EXPONENT = -6
const MAX_EXPONENT = 12

const POSITIVE_CANDIDATES = Array.flatMap(TICK_MULTIPLES, (multiple) =>
  Array.map(Array.range(MIN_EXPONENT, MAX_EXPONENT), (exponent) => Number((multiple * 10 ** exponent).toPrecision(12))),
)
const SORTED_CANDIDATES = Array.sort(POSITIVE_CANDIDATES, Order.Number)
// Zero first, so it shows unless it would crowd an end of the axis.
const CANDIDATES_BY_PRIORITY = [0, ...POSITIVE_CANDIDATES, ...Array.map(POSITIVE_CANDIDATES, (value) => -value)]

// The closest round value at or past `bound`, away from zero, so the axis ends on a tick.
const roundedOut = (bound: number): number => {
  if (bound === 0) {
    return 0
  }
  const sign = Math.sign(bound)
  return Option.match(
    Array.findFirst(SORTED_CANDIDATES, (value) => value >= Math.abs(bound) && sign * value > -1),
    { onNone: () => bound, onSome: (value) => sign * value },
  )
}

// An axis with nothing above zero still spans up to 1.
const highOf = (values: ReadonlyArray<number>) => {
  const high = roundedOut(Math.max(0, ...values))
  if (high === 0) {
    return 1
  }
  return high
}

const shiftedTicks = (low: number, high: number): ReadonlyArray<number> => {
  const minGap = (shift(high) - shift(low)) / (TARGET_TICKS + 1)
  const kept: number[] = Array.dedupe([low, high])
  for (const value of CANDIDATES_BY_PRIORITY) {
    if (value > low && value < high && Array.every(kept, (other) => Math.abs(shift(value) - shift(other)) >= minGap)) {
      kept.push(value)
    }
  }
  return Array.sort(kept, Order.Number)
}

const shiftedBox = (box: Option.Option<BoxSummary>): Option.Option<BoxSummary> =>
  Option.map(box, (summary) => Record.map(summary, shift))

const shiftedBar = (bar: ChartBar): ChartBar => ({ ...bar, value: shift(bar.value), box: shiftedBox(bar.box) })

// Valid only when every drawn value is above -1; the tooltips keep the original values.
export const shiftedLogChartOf = (chart: BarChart): BarChart => {
  const values = Array.flatMap(chart.bars, extentOf)
  const low = roundedOut(Math.min(0, ...values))
  const high = highOf(values)
  const yTicks: ReadonlyArray<YTick> = Array.map(shiftedTicks(low, high), (value) => ({
    value: shift(value),
    label: formatValue(chart.format, value),
  }))
  return { ...chart, yLabel: `${chart.yLabel} (log scale)`, bars: Array.map(chart.bars, shiftedBar), yTicks }
}
