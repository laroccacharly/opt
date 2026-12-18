import { Match, Option } from "effect"
import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"

import type { BarChart } from "./bar-chart.ts"
import type { ChartRenderer } from "./renderer.ts"
import { SvgBarChart } from "./svg-bar-chart.ts"
import { TanstackBarChart } from "./tanstack-bar-chart.ts"

const drawWith = <M>(h: Html.H<M>, renderer: ChartRenderer, chart: BarChart) =>
  Match.value(renderer).pipe(
    Match.when("tanstack", () => TanstackBarChart(h, chart)),
    Match.when("svg", () => SvgBarChart(h, chart)),
    Match.exhaustive,
  )

// Keyed by renderer too, so a swap replaces the card instead of patching one renderer into the other.
// `action` sits at the top right, across from the title.
export const ChartCard = <M>(
  h: Html.H<M>,
  renderer: ChartRenderer,
  chart: BarChart,
  action: Option.Option<View.Content<M>> = Option.none(),
) =>
  h.section
    .key(`${renderer}:${chart.id}`)
    .class("count-chart")
    .children(
      h.div
        .class("chart-head")
        .children(h.h2.class("chart-title").children(chart.title), Option.getOrElse(action, () => false as const)),
      drawWith(h, renderer, chart),
    )
