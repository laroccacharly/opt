import { Array, Match, Option, pipe } from "effect"

import {
  type Comparison,
  type ComparisonStatistic,
  type SweepAverage,
  type ValueFormat,
  comparisonStatisticLabels,
  comparisonStatistics,
} from "#shared"
import type { BarChart, BarDetail, BoxSummary } from "../chart/bar-chart.ts"
import { formatInteger, formatValue } from "../format.ts"

const formatAverage = (format: ValueFormat, value: Option.Option<number>) =>
  Option.match(value, {
    onNone: () => "—",
    onSome: (present) => formatValue(format, present),
  })

const statisticValueOf = (comparison: Comparison, sweep: SweepAverage, statistic: ComparisonStatistic) =>
  Match.value(statistic).pipe(
    Match.whenOr("counted", "missing", (key) => formatInteger(sweep[key])),
    Match.whenOr("p90", "p75", "median", "p25", "p10", "mean", "shiftedGeometricMean", (key) =>
      formatAverage(comparison.format, sweep[key]),
    ),
    Match.exhaustive,
  )

// The shown statistics, top to bottom the way the box reads.
const detailsOf = (
  comparison: Comparison,
  sweep: SweepAverage,
  hidden: ReadonlyArray<ComparisonStatistic>,
): ReadonlyArray<BarDetail> =>
  pipe(
    comparisonStatistics,
    Array.filter((statistic) => !hidden.includes(statistic)),
    Array.map((statistic) => ({
      label: comparisonStatisticLabels[statistic],
      value: statisticValueOf(comparison, sweep, statistic),
    })),
  )

// The averages are all set or all none, depending on whether any job has the metric.
const boxOf = (sweep: SweepAverage): Option.Option<BoxSummary> =>
  Option.all({
    low: sweep.p10,
    q1: sweep.p25,
    median: sweep.median,
    q3: sweep.p75,
    high: sweep.p90,
    mean: sweep.mean,
  })

// One box per sweep; a sweep without any value still gets its place on the axis, empty, at zero.
export const comparisonChartOf = (
  id: string,
  comparison: Comparison,
  hiddenStatistics: ReadonlyArray<ComparisonStatistic>,
): BarChart => ({
  id,
  title: comparison.title,
  xLabel: "Sweep",
  yLabel: "Per job",
  format: comparison.format,
  bars: Array.map(comparison.sweeps, (sweep) => ({
    label: sweep.name,
    value: Option.getOrElse(sweep.p90, () => 0),
    valueLabel: formatAverage(comparison.format, sweep.median),
    details: detailsOf(comparison, sweep, hiddenStatistics),
    box: boxOf(sweep),
  })),
})
