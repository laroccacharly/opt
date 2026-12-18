import { Option, Schema } from "effect"

import { ValueFormat } from "#shared"

// A line of a bar's tooltip.
export const BarDetail = Schema.Struct({ label: Schema.String, value: Schema.String })

export type BarDetail = typeof BarDetail.Type

// A box plot in place of a bar: whiskers from `low` to `high`, a box from `q1` to `q3`,
// a line at the median and a dot at the mean.
export const BoxSummary = Schema.Struct({
  low: Schema.Finite,
  q1: Schema.Finite,
  median: Schema.Finite,
  q3: Schema.Finite,
  high: Schema.Finite,
  mean: Schema.Finite,
})

export type BoxSummary = typeof BoxSummary.Type

// A bar with a box is drawn as the box plot; its value then only places the tooltip.
export const ChartBar = Schema.Struct({
  label: Schema.String,
  value: Schema.Finite,
  valueLabel: Schema.String,
  details: Schema.Array(BarDetail),
  box: Schema.Option(BoxSummary),
})

export type ChartBar = typeof ChartBar.Type

// A y axis tick placed by the chart itself rather than by the renderer, already labelled.
export const YTick = Schema.Struct({ value: Schema.Finite, label: Schema.String })

export type YTick = typeof YTick.Type

// What either renderer draws: labelled bars or boxes in the server's order, the y axis in `format`.
export const BarChart = Schema.Struct({
  id: Schema.String,
  title: Schema.String,
  xLabel: Schema.String,
  yLabel: Schema.String,
  format: ValueFormat,
  bars: Schema.Array(ChartBar),
  // When set, the y axis spans the first to the last tick and shows only these, as for a log scale.
  yTicks: YTick.pipe(Schema.Array, Schema.optionalKey),
})

export type BarChart = typeof BarChart.Type

// The tooltip's lines: the bar's value, then its details. A box's details already list its values.
export const tooltipLinesOf = (chart: BarChart, bar: ChartBar): ReadonlyArray<BarDetail> => {
  if (Option.isSome(bar.box)) {
    return bar.details
  }
  return [{ label: chart.yLabel, value: bar.valueLabel }, ...bar.details]
}

// Every value the bar draws, so the y axis covers whiskers and mean too.
export const extentOf = (bar: ChartBar): ReadonlyArray<number> =>
  Option.match(bar.box, {
    onNone: () => [bar.value],
    onSome: (box) => [box.low, box.high, box.mean],
  })
