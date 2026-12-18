import { Schema } from "effect"

// One bar of a histogram: how many jobs fall in a labelled range.
export const HistogramBin = Schema.Struct({
  label: Schema.String,
  count: Schema.Int,
})

export type HistogramBin = typeof HistogramBin.Type

// Jobs counted into fixed ranges of one metric, with the labels to show it by.
export const Histogram = Schema.Struct({
  id: Schema.String,
  title: Schema.String,
  axisLabel: Schema.String,
  bins: Schema.Array(HistogramBin),
})

export type Histogram = typeof Histogram.Type
