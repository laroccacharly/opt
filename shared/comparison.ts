import { Array, Effect, Schema } from "effect"

import { type ColumnAnnotation, isTextFormat, type UnwrapOption } from "./column.ts"
import { SweepId } from "./sweep.ts"
import { type MetricKey, type Metrics, metricColumns, metricKeys } from "./metrics.ts"

// Text metrics are labels, not numbers; yes/no metrics average to a rate.
type NumericMetric = { [K in MetricKey]: [UnwrapOption<Metrics[K]>] extends [string] ? never : K }[MetricKey]

const metricAnnotation = (key: MetricKey): ColumnAnnotation => Schema.resolveAnnotations(metricColumns[key])!.column!

// `column` only lets a text field take a text format, so the format tells the type apart.
const isNumericMetric = (key: MetricKey): key is NumericMetric => !isTextFormat(metricAnnotation(key).format)

export const ComparableMetric = Schema.Literals(Array.filter(metricKeys, isNumericMetric))

export type ComparableMetric = typeof ComparableMetric.Type

export const comparableMetrics: ReadonlyArray<ComparableMetric> = ComparableMetric.literals

// Every metric carries a `column` annotation, which a test makes sure of.
export const metricAnnotationOf = (metric: ComparableMetric): ColumnAnnotation => metricAnnotation(metric)

// How a chart's values read: job counts, plain numbers, durations, gaps, or a share of jobs.
export const ValueFormat = Schema.Literals(["count", "number", "seconds", "gap", "rate"])

export type ValueFormat = typeof ValueFormat.Type

// Where each sweep sits on a comparison chart, from left to right; a sweep without one comes after them all.
export const SweepOrders = Schema.Record(SweepId, Schema.Int)

export type SweepOrders = typeof SweepOrders.Type

export const ComparisonQuery = Schema.Struct({
  // Absent when no sweep is picked, since an empty list sends no query parameter.
  sweepIds: Schema.Array(SweepId).pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
  metrics: Schema.Array(ComparableMetric),
  // One query parameter holding the orders as JSON; absent when no sweep has one.
  orders: SweepOrders.pipe(Schema.fromJsonString, Schema.optionalKey),
})

export type ComparisonQuery = typeof ComparisonQuery.Type

// One sweep's averages of a metric over its jobs that have it.
export const SweepAverage = Schema.Struct({
  sweepId: Schema.String,
  // The sweep's display name; the id when the sweep has no row in the sweeps table.
  name: Schema.String,
  // None when no job of the sweep has the metric yet.
  mean: Schema.Option(Schema.Finite),
  median: Schema.Option(Schema.Finite),
  // Shifted by 1, by convention. None too when a value is negative, where the geometric mean has no meaning.
  shiftedGeometricMean: Schema.Option(Schema.Finite),
  // The 10th, 25th, 75th and 90th percentiles, for the box plot's box and whiskers.
  p10: Schema.Option(Schema.Finite),
  p25: Schema.Option(Schema.Finite),
  p75: Schema.Option(Schema.Finite),
  p90: Schema.Option(Schema.Finite),
  // Jobs the averages cover, and jobs left out for having no value, such as failed or unfinished ones.
  counted: Schema.Int,
  missing: Schema.Int,
})

export type SweepAverage = typeof SweepAverage.Type

// One metric averaged per sweep, the sweeps by their order, then in alphabetical order of name.
export const Comparison = Schema.Struct({
  metric: ComparableMetric,
  title: Schema.String,
  format: ValueFormat,
  sweeps: Schema.Array(SweepAverage),
  // False when a drawn value is -1 or below, where the shifted log scale, log(1 + v), has no value.
  shiftedLogScalable: Schema.Boolean,
})

export type Comparison = typeof Comparison.Type

// The figures a comparison chart's tooltip can list for each sweep, top to bottom the way the box reads.
export const ComparisonStatistic = Schema.Literals([
  "p90",
  "p75",
  "median",
  "p25",
  "p10",
  "mean",
  "shiftedGeometricMean",
  "counted",
  "missing",
])

export type ComparisonStatistic = typeof ComparisonStatistic.Type

export const comparisonStatistics: ReadonlyArray<ComparisonStatistic> = ComparisonStatistic.literals

export const comparisonStatisticLabels: Readonly<Record<ComparisonStatistic, string>> = {
  p90: "P90",
  p75: "P75",
  median: "Median",
  p25: "P25",
  p10: "P10",
  mean: "Mean",
  shiftedGeometricMean: "Shifted geo. mean",
  counted: "Jobs counted",
  missing: "Jobs without a value",
}
