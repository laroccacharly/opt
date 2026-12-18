import { Array, Option, Schema } from "effect"
import type { Html } from "effect/ui/html"
import { Collapsible } from "effect/ui/kit"

import {
  ComparableMetric,
  type Comparison,
  type ComparisonStatistic,
  type SweepOrders,
  type SweepSummary,
  comparableMetrics,
  comparisonStatisticLabels,
  comparisonStatistics,
  metricAnnotationOf,
} from "#shared"
import type { BarChart } from "../chart/bar-chart.ts"
import { ChartCard } from "../chart/chart-card.ts"
import type { ChartRenderer } from "../chart/renderer.ts"
import { Notice } from "../notice.ts"
import { SelectField } from "../select-field.ts"
import { shiftedLogChartOf } from "../chart/shifted-log.ts"
import { comparisonChartOf } from "./comparison-chart.ts"

// Which of the two side by side comparison charts.
export const CompareSide = Schema.Literals(["left", "right"])

export type CompareSide = typeof CompareSide.Type

export interface CompareSectionProps<M> {
  readonly sweeps: ReadonlyArray<SweepSummary>
  readonly picked: ReadonlyArray<string>
  readonly orders: SweepOrders
  readonly hiddenStatistics: ReadonlyArray<ComparisonStatistic>
  readonly logScaleSides: ReadonlyArray<CompareSide>
  readonly leftMetric: ComparableMetric
  readonly rightMetric: ComparableMetric
  // None until the first answer arrives, in the order left then right.
  readonly comparisons: Option.Option<ReadonlyArray<Comparison>>
  readonly renderer: ChartRenderer
  readonly settingsOpen: boolean
  readonly onCheckSweep: (sweepId: string, picked: boolean) => M
  readonly onPickMetric: (side: CompareSide, metric: ComparableMetric) => M
  readonly onUpdateOrder: (sweepId: string, value: string) => M
  readonly onCheckStatistic: (statistic: ComparisonStatistic, shown: boolean) => M
  readonly onCheckLogScale: (side: CompareSide, logScale: boolean) => M
  readonly onToggleSettings: (open: boolean) => M
}

const metricOptions = Array.map(comparableMetrics, (metric) => ({ value: metric, label: metricAnnotationOf(metric).label }))

const decodeMetric = Schema.decodeUnknownSync(ComparableMetric)

const orderText = (orders: SweepOrders, sweepId: string) =>
  Option.match(Option.fromUndefinedOr(orders[sweepId]), { onNone: () => "", onSome: String })

const SweepRow = <M>(h: Html.H<M>, sweep: SweepSummary, props: CompareSectionProps<M>) =>
  h.tr.key(sweep.sweepId).children(
    h.td.attr("title", sweep.sweepId).children(sweep.name),
    h.td.class("cell-center").children(
      h.input
        .attr("type", "checkbox")
        .attr("aria-label", `Compare ${sweep.name}`)
        .checked(props.picked.includes(sweep.sweepId))
        .on("change", ({ checked }) => props.onCheckSweep(sweep.sweepId, checked)),
    ),
    h.td.children(
      h.input
        .class("order-input")
        .attrs({ type: "number", step: "1", placeholder: "—", "aria-label": `Order of ${sweep.name}` })
        .value(orderText(props.orders, sweep.sweepId))
        .on("input", ({ value }) => props.onUpdateOrder(sweep.sweepId, value)),
    ),
  )

const SweepTable = <M>(h: Html.H<M>, props: CompareSectionProps<M>) =>
  h.div.class("table-scroll").children(
    h.table.class("jobs compare-table").attr("aria-label", "Sweeps to compare").children(
      h.thead.children(
        h.tr.children(h.th.children("Sweep"), h.th.class("cell-center").children("Enabled"), h.th.children("Order")),
      ),
      h.tbody.children(Array.map(props.sweeps, (sweep) => SweepRow(h, sweep, props))),
    ),
  )

const StatisticRow = <M>(h: Html.H<M>, statistic: ComparisonStatistic, props: CompareSectionProps<M>) => {
  const label = comparisonStatisticLabels[statistic]
  return h.tr.key(statistic).children(
    h.td.children(label),
    h.td.class("cell-center").children(
      h.input
        .attr("type", "checkbox")
        .attr("aria-label", `Show ${label}`)
        .checked(!props.hiddenStatistics.includes(statistic))
        .on("change", ({ checked }) => props.onCheckStatistic(statistic, checked)),
    ),
  )
}

const StatisticTable = <M>(h: Html.H<M>, props: CompareSectionProps<M>) =>
  h.div.class("table-scroll").children(
    h.table.class("jobs compare-table").attr("aria-label", "Statistics to show").children(
      h.thead.children(h.tr.children(h.th.children("Statistic"), h.th.class("cell-center").children("Enabled"))),
      h.tbody.children(Array.map(comparisonStatistics, (statistic) => StatisticRow(h, statistic, props))),
    ),
  )

const scaledChart = (chart: BarChart, logScale: boolean) => {
  if (logScale) {
    return shiftedLogChartOf(chart)
  }
  return chart
}

const logScaleTitle = (comparison: Comparison) => {
  if (comparison.shiftedLogScalable) {
    return "Draw the y axis as log(1 + value)"
  }
  return "Unavailable: some values are -1 or below"
}

const LogScaleToggle = <M>(h: Html.H<M>, side: CompareSide, comparison: Comparison, props: CompareSectionProps<M>) =>
  h.label.class("chart-action").attr("title", logScaleTitle(comparison)).children(
    h.input
      .attr("type", "checkbox")
      .checked(props.logScaleSides.includes(side) && comparison.shiftedLogScalable)
      .disabled(!comparison.shiftedLogScalable)
      .on("change", ({ checked }) => props.onCheckLogScale(side, checked)),
    h.span.children("Log scale"),
  )

const comparisonIndexOf = (side: CompareSide) => CompareSide.literals.indexOf(side)

const ComparisonChart = <M>(h: Html.H<M>, side: CompareSide, props: CompareSectionProps<M>) => {
  const comparison = Option.flatMap(props.comparisons, (comparisons) => Array.get(comparisons, comparisonIndexOf(side)))
  if (Option.isNone(comparison) || props.picked.length === 0) {
    return false
  }
  const logScale = props.logScaleSides.includes(side) && comparison.value.shiftedLogScalable
  const chart = comparisonChartOf(`${side}:${comparison.value.metric}`, comparison.value, props.hiddenStatistics)
  return ChartCard(
    h,
    props.renderer,
    scaledChart(chart, logScale),
    Option.some(LogScaleToggle(h, side, comparison.value, props)),
  )
}

const MetricColumn = <M>(h: Html.H<M>, side: CompareSide, metric: ComparableMetric, props: CompareSectionProps<M>) =>
  h.div.key(side).class("compare-column").children(
    SelectField(h, {
      label: "Metric",
      value: metric,
      options: metricOptions,
      onChange: (value) => props.onPickMetric(side, decodeMetric(value)),
    }),
    ComparisonChart(h, side, props),
  )

const EmptyPick = <M>(h: Html.H<M>, props: CompareSectionProps<M>) => {
  if (props.picked.length > 0) {
    return false
  }
  return Notice(h, "Open the settings below and enable sweeps to compare them.")
}

const settingsLabel = (open: boolean) => {
  if (open) {
    return "Hide settings"
  }
  return "Show settings"
}

// Closed by default, so the charts lead and the pickers stay out of the way.
const SettingsPanel = <M>(h: Html.H<M>, props: CompareSectionProps<M>) =>
  Collapsible(h, {
    props: { open: props.settingsOpen },
    onEmit: {
      Toggled: ({ open }) => props.onToggleSettings(open),
      // The kit reads `undefined` as "ignore this event"; nothing waits on the panel settling.
      // oxlint-disable-next-line ts-lint/no-undefined
      Settled: () => undefined,
    },
    view: (collapsible) =>
      collapsible.root(h.div.class("compare-settings")).children(
        collapsible
          .trigger(h.button.attr("type", "button").class("chip-button"))
          .children(settingsLabel(props.settingsOpen)),
        collapsible
          .panel(h.div.class("compare-settings-panel"))
          ?.children(h.div.class("compare-tables").children(SweepTable(h, props), StatisticTable(h, props))),
      ),
  })

// Picked sweeps side by side: each chart averages one metric per sweep.
export const CompareSection = <M>(h: Html.H<M>, props: CompareSectionProps<M>) =>
  h.section.class("compare").children(
    h.h2.class("section-title").children("Compare sweeps"),
    EmptyPick(h, props),
    h.div.class("count-charts").children(
      MetricColumn(h, "left", props.leftMetric, props),
      MetricColumn(h, "right", props.rightMetric, props),
    ),
    SettingsPanel(h, props),
  )
