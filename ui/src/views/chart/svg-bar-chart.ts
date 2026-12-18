import { Array, Effect, Option, Queue, Schema, Stream } from "effect"
import { Component, Mount, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"

import {
  BOX_WHISKER_CAP_SPAN,
  DEFAULT_CHART_WIDTH,
  TICK_LABEL_GAP,
  X_AXIS_TITLE_BOTTOM_PAD,
  X_LABEL_OFFSET,
} from "../../constants.ts"
import { BarChart, type ChartBar, tooltipLinesOf } from "./bar-chart.ts"
import {
  type ChartLayout,
  type LaidOutBar,
  type LaidOutBox,
  type TickItem,
  layoutBarChart,
} from "./svg-chart-layout.ts"
import { type Point, placeTooltip } from "./tooltip-placement.ts"

const SvgBarChartModel = Schema.Struct({
  width: Schema.Finite,
  hovered: Schema.Option(Schema.Int),
  focused: Schema.Option(Schema.Int),
})

type SvgBarChartModel = typeof SvgBarChartModel.Type

const SvgBarChartMessage = UiSchema.TaggedEnum({
  Resized: { width: Schema.Finite },
  HoveredBar: { index: Schema.Int },
  LeftBar: { index: Schema.Int },
  FocusedBar: { index: Schema.Int },
  BlurredBar: { index: Schema.Int },
  Dismissed: {},
})

type SvgBarChartMessage = typeof SvgBarChartMessage.Type

const TooltipAnchor = Schema.Struct({
  x: Schema.Finite,
  y: Schema.Finite,
  chartWidth: Schema.Finite,
  chartHeight: Schema.Finite,
})

type TooltipAnchor = typeof TooltipAnchor.Type

const ariaLabelOf = (chart: BarChart, bar: ChartBar) =>
  Array.join([bar.label, ...Array.map(tooltipLinesOf(chart, bar), (line) => `${line.label} ${line.value}`)], ", ")

const observeResize = (nodes: ReadonlyArray<Element>, onResize: () => void) =>
  Effect.acquireRelease(
    Effect.sync((): Option.Option<ResizeObserver> => {
      if (typeof ResizeObserver === "undefined") {
        return Option.none()
      }
      const observer = new ResizeObserver(onResize)
      for (const node of nodes) {
        observer.observe(node)
      }
      return Option.some(observer)
    }),
    (observer) =>
      Effect.sync(() => {
        if (Option.isSome(observer)) {
          observer.value.disconnect()
        }
      }),
  )

const MeasureChartWidth = Mount.makeStream("MeasureChartWidth", {}, (node: HTMLDivElement) =>
  Stream.callback<number>((queue) =>
    Effect.gen(function* () {
      let last = 0
      const report = () => {
        const width = node.clientWidth
        if (width > 0 && width !== last) {
          last = width
          Queue.offerUnsafe(queue, width)
        }
      }
      report()
      yield* observeResize([node], report)
    }),
  ),
)

const positionTooltip = (tip: HTMLDivElement, anchor: TooltipAnchor) => {
  const container = tip.parentElement
  if (container === null) {
    return
  }
  const svg = container.querySelector("svg")
  if (svg === null) {
    return
  }
  const containerRect = container.getBoundingClientRect()
  const svgRect = svg.getBoundingClientRect()
  if (svgRect.width === 0 || svgRect.height === 0) {
    return
  }
  // Reset before measuring so moving from the right edge does not keep a narrowed wrap width.
  tip.style.left = "0px"
  tip.style.top = "0px"
  const pixelAnchor: Point = {
    x: svgRect.left - containerRect.left + (anchor.x / anchor.chartWidth) * svgRect.width,
    y: svgRect.top - containerRect.top + (anchor.y / anchor.chartHeight) * svgRect.height,
  }
  const placed = placeTooltip(
    pixelAnchor,
    { width: tip.offsetWidth, height: tip.offsetHeight },
    { width: container.clientWidth, height: container.clientHeight },
  )
  tip.style.left = `${placed.left}px`
  tip.style.top = `${placed.top}px`
  tip.dataset.placement = placed.placement
}

const PositionTooltip = Mount.make(
  "PositionTooltip",
  { args: TooltipAnchor },
  (node: HTMLDivElement, initial, changes) =>
    Effect.gen(function* () {
      let current = initial
      positionTooltip(node, current)
      const observed: Element[] = [node]
      if (node.parentElement !== null) {
        observed.push(node.parentElement)
      }
      yield* observeResize(observed, () => positionTooltip(node, current))
      yield* changes.pipe(
        Stream.drop(1),
        Stream.runForEach((next) =>
          Effect.sync(() => {
            current = next
            positionTooltip(node, current)
          }),
        ),
      )
      return Component.noop
    }),
)

const focusMessageFor = (index: number, focusVisible: boolean) => {
  if (focusVisible) {
    return SvgBarChartMessage.FocusedBar({ index })
  }
  return
}

const keydownMessageFor = (key: string) => {
  if (key === "Escape") {
    return SvgBarChartMessage.Dismissed()
  }
  return
}

const GridLine = (h: Html.H<SvgBarChartMessage>, tick: TickItem, layout: ChartLayout) => {
  const y = String(tick.y)
  return h.g.key(String(tick.value)).children(
    h.line.class("chart-grid").attrs({
      x1: String(layout.margin.left),
      x2: String(layout.width - layout.margin.right),
      y1: y,
      y2: y,
    }),
    h.svgText
      .class("chart-tick")
      .attrs({ x: String(layout.margin.left - TICK_LABEL_GAP), y, "text-anchor": "end", "dominant-baseline": "middle" })
      .children(tick.label),
  )
}

const XLabel = (h: Html.H<SvgBarChartMessage>, item: LaidOutBar, layout: ChartLayout) => {
  if (!item.showLabel) {
    return false
  }
  return h.svgText
    .class("chart-tick")
    .attrs({
      x: String(item.centerX),
      y: String(layout.plotBottom + X_LABEL_OFFSET),
      "text-anchor": "middle",
    })
    .children(item.bar.label)
}

const horizontalLine = (h: Html.H<SvgBarChartMessage>, className: string, x1: number, x2: number, y: number) =>
  h.line.class(className).attrs({ x1: String(x1), x2: String(x2), y1: String(y), y2: String(y) })

const verticalLine = (h: Html.H<SvgBarChartMessage>, className: string, x: number, y1: number, y2: number) =>
  h.line.class(className).attrs({ x1: String(x), x2: String(x), y1: String(y1), y2: String(y2) })

// Whiskers p10 to p90 with caps, the box p25 to p75, crossed by a green median line and a red mean line.
const BoxShape = (h: Html.H<SvgBarChartMessage>, item: LaidOutBar, box: LaidOutBox, band: number) => {
  const left = item.barX
  const right = item.barX + item.barWidth
  const capHalf = (band * BOX_WHISKER_CAP_SPAN) / 2
  return h.g.class("svg-box").children(
    verticalLine(h, "svg-box-whisker", item.centerX, box.lowY, box.q1Y),
    verticalLine(h, "svg-box-whisker", item.centerX, box.q3Y, box.highY),
    horizontalLine(h, "svg-box-whisker", item.centerX - capHalf, item.centerX + capHalf, box.lowY),
    horizontalLine(h, "svg-box-whisker", item.centerX - capHalf, item.centerX + capHalf, box.highY),
    h.rect.class("svg-bar-fill", "svg-box-body").attrs({
      x: String(left),
      y: String(box.q3Y),
      width: String(item.barWidth),
      height: String(Math.max(0, box.q1Y - box.q3Y)),
    }),
    horizontalLine(h, "svg-box-median", left, right, box.medianY),
    horizontalLine(h, "svg-box-mean", left, right, box.meanY),
  )
}

const BarShape = (h: Html.H<SvgBarChartMessage>, item: LaidOutBar, layout: ChartLayout) =>
  Option.match(item.box, {
    onSome: (box) => BoxShape(h, item, box, layout.band),
    onNone: () =>
      h.rect.class("svg-bar-fill").attrs({
        x: String(item.barX),
        y: String(item.barTop),
        width: String(item.barWidth),
        height: String(item.barHeight),
        rx: "2",
      }),
  })

const Bar = (h: Html.H<SvgBarChartMessage>, chart: BarChart, item: LaidOutBar, layout: ChartLayout, active: boolean) =>
  h.g
    .key(String(item.index))
    .class("svg-bar")
    .attrs({
      tabindex: "0",
      role: "img",
      "aria-label": ariaLabelOf(chart, item.bar),
      "data-active": String(active),
    })
    .on("pointerenter", () => SvgBarChartMessage.HoveredBar({ index: item.index }))
    .on("pointerleave", () => SvgBarChartMessage.LeftBar({ index: item.index }))
    .on("focus", ({ focusVisible }) => focusMessageFor(item.index, focusVisible))
    .on("blur", () => SvgBarChartMessage.BlurredBar({ index: item.index }))
    .on("keydown", ({ key }) => keydownMessageFor(key))
    .children(
      // Covers the whole band, so a short bar is still easy to hover.
      h.rect.class("svg-bar-hit").attrs({
        x: String(item.bandX),
        y: String(layout.margin.top),
        width: String(layout.band),
        height: String(layout.plotHeight),
      }),
      BarShape(h, item, layout),
      XLabel(h, item, layout),
    )

const Tooltip = (h: Html.H<SvgBarChartMessage>, chart: BarChart, item: LaidOutBar, layout: ChartLayout) => {
  const lines = tooltipLinesOf(chart, item.bar)
  return h.div
    .class("svg-bar-tip")
    // Visual mirror of the focused bar's aria-label, so screen readers do not announce it twice.
    .attrs({ "aria-hidden": "true", "data-tooltip": "true" })
    .onMount(
      PositionTooltip({
        x: item.centerX,
        y: item.anchorY,
        chartWidth: layout.width,
        chartHeight: layout.height,
      }),
    )
    .children(
      h.div.class("svg-bar-tip-title").children(item.bar.label),
      h.div.class("svg-bar-tip-rows").children(
        Array.map(lines, (line, index) =>
          h.div.key(String(index)).class("svg-bar-tip-row").children(
            h.span.class("svg-bar-tip-label").children(line.label),
            h.span.class("svg-bar-tip-value").children(line.value),
          ),
        ),
      ),
    )
}

const activeItemOf = (bars: ReadonlyArray<LaidOutBar>, model: SvgBarChartModel): Option.Option<LaidOutBar> =>
  Option.orElse(model.hovered, () => model.focused).pipe(Option.flatMap((index) => Array.get(bars, index)))

const ActiveTooltip = (
  h: Html.H<SvgBarChartMessage>,
  chart: BarChart,
  active: Option.Option<LaidOutBar>,
  layout: ChartLayout,
) =>
  Option.match(active, {
    onNone: () => false as const,
    onSome: (item) => Tooltip(h, chart, item, layout),
  })

const SvgBarChartDef = Html.component({
  name: "SvgBarChart",
  props: BarChart,
  model: SvgBarChartModel,
  message: SvgBarChartMessage,
})

const clearIfMatches = (current: Option.Option<number>, index: number): Option.Option<number> => {
  if (Option.isSome(current) && current.value === index) {
    return Option.none()
  }
  return current
}

const update = {
  Resized: SvgBarChartDef.update("Resized", ($, { width }) => $.evolve({ width })),
  HoveredBar: SvgBarChartDef.update("HoveredBar", ($, { index }) => $.evolve({ hovered: Option.some(index) })),
  LeftBar: SvgBarChartDef.update("LeftBar", ($, { index }) =>
    $.evolve({ hovered: (current) => clearIfMatches(current, index) }),
  ),
  FocusedBar: SvgBarChartDef.update("FocusedBar", ($, { index }) => $.evolve({ focused: Option.some(index) })),
  BlurredBar: SvgBarChartDef.update("BlurredBar", ($, { index }) =>
    $.evolve({ focused: (current) => clearIfMatches(current, index) }),
  ),
  Dismissed: SvgBarChartDef.update("Dismissed", ($) => $.evolve({ hovered: Option.none(), focused: Option.none() })),
}

const view = SvgBarChartDef.view((h, model) => {
  const chart = h.props
  const layout = layoutBarChart(chart.bars, chart.format, model.width, Option.fromUndefinedOr(chart.yTicks))
  const active = activeItemOf(layout.bars, model)

  return h.div
    .class("chart-surface", "svg-chart")
    .onMount(MeasureChartWidth().pipe(Mount.map((width) => SvgBarChartMessage.Resized({ width }))))
    .children(
      h.svg
        .class("svg-histogram")
        .attrs({
          viewBox: `0 0 ${layout.width} ${layout.height}`,
          height: String(layout.height),
          "font-size": String(layout.fontSize),
          role: "group",
          "aria-label": chart.title,
        })
        .children(
          h.g.children(Array.map(layout.ticks, (tick) => GridLine(h, tick, layout))),
          h.line.class("chart-axis").attrs({
            x1: String(layout.margin.left),
            x2: String(layout.width - layout.margin.right),
            y1: String(layout.plotBottom),
            y2: String(layout.plotBottom),
          }),
          h.g.children(
            Array.map(layout.bars, (item) =>
              Bar(h, chart, item, layout, Option.isSome(active) && active.value.index === item.index),
            ),
          ),
          h.svgText
            .class("chart-axis-label")
            .attrs({
              x: String(layout.margin.left + layout.plotWidth / 2),
              y: String(layout.height - X_AXIS_TITLE_BOTTOM_PAD),
              "text-anchor": "middle",
            })
            .children(chart.xLabel),
          h.svgText
            .class("chart-axis-label")
            .attrs({
              x: "0",
              y: "0",
              "text-anchor": "middle",
              "dominant-baseline": "middle",
              transform: `translate(${layout.yAxisTitleX} ${layout.margin.top + layout.plotHeight / 2}) rotate(-90)`,
            })
            .children(chart.yLabel),
        ),
      ActiveTooltip(h, chart, active, layout),
    )
})

export const SvgBarChartComponent = SvgBarChartDef.make({
  init: () => ({ width: DEFAULT_CHART_WIDTH, hovered: Option.none(), focused: Option.none() }),
  update,
  view,
})

// The same chart as TanStack's, bars or boxes, drawn with `h`'s SVG tags and an HTML tooltip overlay.
export const SvgBarChart = <M>(h: Html.H<M>, chart: BarChart) =>
  SvgBarChartComponent(h, { key: chart.id, props: chart })
