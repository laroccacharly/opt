import { Array, Option } from "effect"
import type { Html } from "effect/ui/html"

import type { Histogram } from "#shared"
import type { BarChart } from "../chart/bar-chart.ts"
import { ChartCard } from "../chart/chart-card.ts"
import type { ChartRenderer } from "../chart/renderer.ts"
import { RendererToggle } from "../chart/renderer-toggle.ts"
import { formatInteger } from "../format.ts"

export interface HistogramChartsProps<M> {
  readonly histograms: ReadonlyArray<Histogram>
  readonly renderer: ChartRenderer
  readonly onPickRenderer: (renderer: ChartRenderer) => M
}

const barChartOf = (histogram: Histogram): BarChart => ({
  id: histogram.id,
  title: histogram.title,
  xLabel: histogram.axisLabel,
  yLabel: "Jobs",
  format: "count",
  bars: Array.map(histogram.bins, (bin) => ({
    label: bin.label,
    value: bin.count,
    valueLabel: formatInteger(bin.count),
    details: [],
    box: Option.none(),
  })),
})

// One card per histogram the server sent, drawn by the picked renderer.
export const HistogramCharts = <M>(h: Html.H<M>, props: HistogramChartsProps<M>) =>
  h.div.class("histograms").children(
    RendererToggle(h, { renderer: props.renderer, onPick: props.onPickRenderer }),
    h.div.class("count-charts").children(
      Array.map(props.histograms, (histogram) => ChartCard(h, props.renderer, barChartOf(histogram))),
    ),
  )
