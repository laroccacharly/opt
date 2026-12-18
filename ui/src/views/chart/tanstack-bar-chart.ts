import { type ChartPoint, barY, defineChart, link, ruleY, tickY } from "@tanstack/charts"
import { mountChart } from "@tanstack/charts/dom"
import { scaleBand } from "@tanstack/charts/scales/band"
import { scaleLinear } from "@tanstack/charts/scales/linear"
import { tooltip } from "@tanstack/charts/tooltip"
import { Array, Effect, Option, Stream } from "effect"
import { Component, Mount } from "effect/ui"
import type { Html } from "effect/ui/html"

import {
  BAND_PADDING,
  BOX_FILL_OPACITY,
  BOX_STAT_LINE_WIDTH,
  BOX_WHISKER_CAP_SPAN,
  CHART_HEIGHT,
  TANSTACK_BAR_INSET,
} from "../../constants.ts"
import { formatValue } from "../format.ts"
import { BarChart, type BoxSummary, type ChartBar, tooltipLinesOf } from "./bar-chart.ts"

const tooltipContentOf = (chart: BarChart) => (points: ReadonlyArray<ChartPoint<ChartBar>>) => {
  const bar = points[0]?.datum
  if (bar === undefined) {
    return { rows: [] }
  }
  return { title: bar.label, rows: tooltipLinesOf(chart, bar) }
}

// A bar with its box's values beside it, so every mark reads them by name and tooltips still get the bar.
type BoxRow = ChartBar & BoxSummary

const boxRowOf = (bar: ChartBar): ReadonlyArray<BoxRow> =>
  Option.match(bar.box, {
    onNone: () => [],
    onSome: (box) => [{ ...bar, ...box }],
  })

const boxRowsOf = (bars: ReadonlyArray<ChartBar>) => Array.flatMap(bars, boxRowOf)

const plainBarsOf = (bars: ReadonlyArray<ChartBar>) => Array.filter(bars, (bar) => Option.isNone(bar.box))

// A thick line across the box, in the colour that tells the median and the mean apart.
const statLine = (rows: ReadonlyArray<BoxRow>, y: "median" | "mean", stroke: string) =>
  tickY(rows, { x: "label", y, stroke, strokeWidth: BOX_STAT_LINE_WIDTH, inset: TANSTACK_BAR_INSET })

// The same marks as TanStack's `boxY`, but from the server's percentiles instead of raw values.
const boxMarks = (rows: ReadonlyArray<BoxRow>) => [
  // Two whiskers, so they stop at the box's edges instead of showing through its fill.
  link(rows, { x1: "label", y1: "low", x2: "label", y2: "q1", stroke: "currentColor", lineCap: "butt" }),
  link(rows, { x1: "label", y1: "q3", x2: "label", y2: "high", stroke: "currentColor", lineCap: "butt" }),
  tickY(rows, { x: "label", y: "low", stroke: "currentColor", span: BOX_WHISKER_CAP_SPAN }),
  tickY(rows, { x: "label", y: "high", stroke: "currentColor", span: BOX_WHISKER_CAP_SPAN }),
  barY(rows, {
    x: "label",
    y: "median",
    y1: "q1",
    y2: "q3",
    inset: TANSTACK_BAR_INSET,
    fill: "var(--running)",
    fillOpacity: BOX_FILL_OPACITY,
    stroke: "currentColor",
  }),
  statLine(rows, "median", "var(--median)"),
  statLine(rows, "mean", "var(--mean)"),
]

// The zero rule keeps zero on the axis, as the SVG renderer does, even when every box floats above it.
const chartMarks = (chart: BarChart) => [
  ruleY([0], { stroke: "currentColor", strokeOpacity: 0.4 }),
  barY(plainBarsOf(chart.bars), { x: "label", y: "value", inset: TANSTACK_BAR_INSET, fill: "var(--running)" }),
  ...boxMarks(boxRowsOf(chart.bars)),
]

// The chart's own ticks fix the domain and are the only ones drawn, labelled as the chart says.
const yScaleOf = (chart: BarChart) => {
  if (chart.yTicks === undefined || chart.yTicks.length === 0) {
    return {
      scale: scaleLinear,
      nice: true,
      grid: true,
      axis: { label: chart.yLabel, ticks: { format: (value: number) => formatValue(chart.format, value) } },
    }
  }
  const ticks = chart.yTicks
  const labels = new Map(Array.map(ticks, (tick) => [tick.value, tick.label] as const))
  return {
    // A scale, not a factory: TanStack would infer a factory's domain from the data, dropping the rounded-out ends.
    scale: scaleLinear().domain([ticks[0]!.value, ticks.at(-1)!.value]),
    grid: true,
    axis: {
      label: chart.yLabel,
      ticks: {
        values: Array.map(ticks, (tick) => tick.value),
        format: (value: number) => labels.get(value) ?? "",
      },
    },
  }
}

// The bars keep the server's order, which is the scale's order too.
const chartOptions = (chart: BarChart) => ({
  definition: defineChart(
    {
      marks: chartMarks(chart),
      scales: {
        x: {
          scale: () =>
            scaleBand<string>()
              .domain(Array.map(chart.bars, (bar) => bar.label))
              .padding(BAND_PADDING),
          axis: { label: chart.xLabel },
        },
        y: yScaleOf(chart),
      },
    },
    { tooltip: { use: tooltip, content: tooltipContentOf(chart) } },
  ),
  height: CHART_HEIGHT,
  ariaLabel: chart.title,
})

// TanStack Charts owns the element's SVG: drawn on mount, redrawn when the chart changes,
// destroyed with the element.
const DrawBarChart = Mount.make(
  "DrawBarChart",
  { args: BarChart },
  (node: HTMLDivElement, initial, changes) =>
    Effect.gen(function* () {
      const host = yield* Effect.acquireRelease(
        Effect.sync(() => mountChart(node, chartOptions(initial))),
        (chart) => Effect.sync(() => chart.destroy()),
      )
      yield* changes.pipe(
        Stream.drop(1),
        Stream.runForEach((next) => Effect.sync(() => host.update(chartOptions(next)))),
      )
      return Component.noop
    }),
)

export const TanstackBarChart = <M>(h: Html.H<M>, chart: BarChart) =>
  h.div.class("chart-surface").onMount(DrawBarChart(chart))
