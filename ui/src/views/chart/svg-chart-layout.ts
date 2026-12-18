import { Array, Option, pipe } from "effect"

import type { ValueFormat } from "#shared"
import {
  AXIS_TITLE_GAP,
  BAND_PADDING,
  CHART_FONT_SIZE,
  CHART_HEIGHT,
  CHART_MARGIN_BOTTOM,
  CHART_MARGIN_RIGHT,
  CHART_MARGIN_TOP,
  CHART_MIN_MARGIN_LEFT,
  COMPACT_CHART_FONT_SIZE,
  COMPACT_CHART_WIDTH,
  MIN_X_LABEL_GAP,
  OUTER_LEFT_PAD,
  TARGET_TICKS,
  TICK_LABEL_GAP,
  X_CHAR_WIDTH_RATIO,
  Y_CHAR_WIDTH_RATIO,
} from "../../constants.ts"
import { formatValue } from "../format.ts"
import { type BoxSummary, type ChartBar, type YTick, extentOf } from "./bar-chart.ts"

interface ChartMargin {
  readonly top: number
  readonly right: number
  readonly bottom: number
  readonly left: number
}

// A box plot's y positions, in SVG units.
export interface LaidOutBox {
  readonly lowY: number
  readonly q1Y: number
  readonly medianY: number
  readonly q3Y: number
  readonly highY: number
  readonly meanY: number
}

export interface LaidOutBar {
  readonly index: number
  readonly bar: ChartBar
  readonly bandX: number
  readonly barX: number
  readonly barWidth: number
  readonly barTop: number
  readonly barHeight: number
  readonly centerX: number
  readonly anchorY: number
  readonly showLabel: boolean
  readonly box: Option.Option<LaidOutBox>
}

export interface TickItem {
  readonly value: number
  readonly label: string
  readonly y: number
}

export interface ChartLayout {
  readonly width: number
  readonly height: number
  readonly fontSize: number
  readonly margin: ChartMargin
  readonly plotWidth: number
  readonly plotHeight: number
  readonly plotBottom: number
  readonly yAxisTitleX: number
  readonly band: number
  readonly ticks: ReadonlyArray<TickItem>
  readonly bars: ReadonlyArray<LaidOutBar>
}

interface LabelSpan {
  readonly index: number
  readonly left: number
  readonly right: number
}

const spanOf = (min: number, max: number) => {
  const span = max - min
  if (span > 0) {
    return span
  }
  return 1
}

// Simple 1/2/5 steps (whole numbers for counts). TanStack derives its own `nice` linear ticks,
// so non-count axes can differ slightly by tick density while keeping clean bounds around zero.
const tickStepFor = (min: number, max: number, format: ValueFormat) => {
  const raw = spanOf(min, max) / TARGET_TICKS
  const magnitude = 10 ** Math.floor(Math.log10(raw))
  const step = pipe(
    [1, 2, 5, 10],
    Array.map((factor) => factor * magnitude),
    Array.findFirst((candidate) => candidate >= raw),
    Option.getOrElse(() => raw),
  )
  if (format === "count") {
    return Math.max(1, step)
  }
  return step
}

// Multiplied out from whole steps so ticks carry no float drift such as 0.30000000000000004.
const ticksForRange = (min: number, max: number, format: ValueFormat) => {
  const step = tickStepFor(min, max, format)
  const lowerIndex = Math.min(0, Math.floor(min / step + 1e-9))
  const rawUpperIndex = Math.max(0, Math.ceil(max / step - 1e-9))
  const upperIndex = Math.max(rawUpperIndex, lowerIndex + 1)
  return globalThis.Array.from({ length: upperIndex - lowerIndex + 1 }, (_, offset) =>
    Number(((lowerIndex + offset) * step).toPrecision(12)),
  )
}

const marginLeftFor = (ticks: ReadonlyArray<YTick>, fontSize: number) => {
  const longest = Math.max(0, ...Array.map(ticks, (tick) => tick.label.length))
  const ticksWidth = longest * fontSize * Y_CHAR_WIDTH_RATIO
  return Math.max(CHART_MIN_MARGIN_LEFT, Math.ceil(ticksWidth + TICK_LABEL_GAP + AXIS_TITLE_GAP + fontSize + OUTER_LEFT_PAD))
}

const spansCollide = (left: LabelSpan, right: LabelSpan) =>
  !(left.right + MIN_X_LABEL_GAP <= right.left || right.right + MIN_X_LABEL_GAP <= left.left)

const collidesWithAny = (candidate: LabelSpan, selected: ReadonlyArray<LabelSpan>) =>
  Array.some(selected, (other) => spansCollide(candidate, other))

// Orders intermediate labels by breadth-first midpoint splits so thinned labels stay evenly spaced.
const splitLevel = (level: ReadonlyArray<ReadonlyArray<LabelSpan>>) => {
  const picks: LabelSpan[] = []
  const next: ReadonlyArray<LabelSpan>[] = []
  for (const range of level) {
    const middle = Math.floor(range.length / 2)
    const item = range[middle]
    if (item !== undefined) {
      picks.push(item)
    }
    if (middle > 0) {
      next.push(range.slice(0, middle))
    }
    if (middle + 1 < range.length) {
      next.push(range.slice(middle + 1))
    }
  }
  return { picks, next }
}

const distributedOrder = (spans: ReadonlyArray<LabelSpan>): ReadonlyArray<LabelSpan> => {
  if (spans.length === 0) {
    return []
  }
  const ordered: LabelSpan[] = []
  let level: ReadonlyArray<ReadonlyArray<LabelSpan>> = [spans]
  while (level.length > 0) {
    const step = splitLevel(level)
    ordered.push(...step.picks)
    level = step.next
  }
  return ordered
}

// Keeps the first and last X labels first, then fills evenly spaced labels that do not overlap.
const visibleXLabelsFor = (spans: ReadonlyArray<LabelSpan>): ReadonlySet<number> => {
  if (spans.length < 2) {
    return new Set(Array.map(spans, (span) => span.index))
  }
  const selected: LabelSpan[] = []
  const first = spans[0]
  const last = spans.at(-1)
  if (first !== undefined) {
    selected.push(first)
  }
  if (last !== undefined && last !== first && !collidesWithAny(last, selected)) {
    selected.push(last)
  }
  for (const candidate of distributedOrder(spans.slice(1, -1))) {
    if (!collidesWithAny(candidate, selected)) {
      selected.push(candidate)
    }
  }
  return new Set(Array.map(selected, (span) => span.index))
}

const layOutBox = (box: Option.Option<BoxSummary>, yOf: (value: number) => number): Option.Option<LaidOutBox> =>
  Option.map(box, (summary) => ({
    lowY: yOf(summary.low),
    q1Y: yOf(summary.q1),
    medianY: yOf(summary.median),
    q3Y: yOf(summary.q3),
    highY: yOf(summary.high),
    meanY: yOf(summary.mean),
  }))

const fontSizeFor = (width: number) => {
  if (width < COMPACT_CHART_WIDTH) {
    return COMPACT_CHART_FONT_SIZE
  }
  return CHART_FONT_SIZE
}

// Ticks from the data's range, unless the chart placed its own.
const yTicksFor = (
  bars: ReadonlyArray<ChartBar>,
  format: ValueFormat,
  given: Option.Option<ReadonlyArray<YTick>>,
): ReadonlyArray<YTick> =>
  Option.getOrElse(given, () => {
    const values = Array.flatMap(bars, extentOf)
    return Array.map(ticksForRange(Math.min(0, ...values), Math.max(0, ...values), format), (value) => ({
      value,
      label: formatValue(format, value),
    }))
  })

export const layoutBarChart = (
  bars: ReadonlyArray<ChartBar>,
  format: ValueFormat,
  rawWidth: number,
  givenTicks: Option.Option<ReadonlyArray<YTick>> = Option.none(),
): ChartLayout => {
  const width = Math.max(1, rawWidth)
  const fontSize = fontSizeFor(width)
  const yTicks = yTicksFor(bars, format, givenTicks)
  const margin: ChartMargin = {
    top: CHART_MARGIN_TOP,
    right: CHART_MARGIN_RIGHT,
    bottom: CHART_MARGIN_BOTTOM,
    left: marginLeftFor(yTicks, fontSize),
  }
  const plotWidth = Math.max(1, width - margin.left - margin.right)
  const plotHeight = CHART_HEIGHT - margin.top - margin.bottom
  const plotBottom = margin.top + plotHeight
  const domainMin = yTicks[0]?.value ?? 0
  const domainMax = yTicks.at(-1)?.value ?? 1
  const domainSpan = spanOf(domainMin, domainMax)
  const yOf = (value: number) => margin.top + plotHeight * ((domainMax - value) / domainSpan)
  const baselineY = yOf(0)

  const ticks: ReadonlyArray<TickItem> = Array.map(yTicks, (tick) => ({ ...tick, y: yOf(tick.value) }))

  const band = plotWidth / Math.max(1, bars.length)
  const barWidth = band * (1 - BAND_PADDING)
  const labelSpans: ReadonlyArray<LabelSpan> = Array.map(bars, (bar, index) => {
    const centerX = margin.left + band * index + band / 2
    const halfWidth = (bar.label.length * fontSize * X_CHAR_WIDTH_RATIO) / 2
    return { index, left: centerX - halfWidth, right: centerX + halfWidth }
  })
  const visibleLabels = visibleXLabelsFor(labelSpans)

  const laidOutBars: ReadonlyArray<LaidOutBar> = Array.map(bars, (bar, index) => {
    const bandX = margin.left + band * index
    const barX = bandX + (band - barWidth) / 2
    const valueY = yOf(bar.value)
    return {
      index,
      bar,
      bandX,
      barX,
      barWidth,
      barTop: Math.min(valueY, baselineY),
      barHeight: Math.abs(baselineY - valueY),
      centerX: barX + barWidth / 2,
      anchorY: valueY,
      showLabel: visibleLabels.has(index),
      box: layOutBox(bar.box, yOf),
    }
  })

  return {
    width,
    height: CHART_HEIGHT,
    fontSize,
    margin,
    plotWidth,
    plotHeight,
    plotBottom,
    yAxisTitleX: Math.ceil(fontSize / 2 + OUTER_LEFT_PAD),
    band,
    ticks,
    bars: laidOutBars,
  }
}
