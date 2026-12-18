import { describe, expect, it } from "bun:test"
import { Array, Effect, Option, Order, pipe } from "effect"
import { Locator, TestHost } from "effect/ui/testing"

import type { BarChart } from "../ui/src/views/chart/bar-chart.ts"
import { SvgBarChartComponent } from "../ui/src/views/chart/svg-bar-chart.ts"
import { shiftedLogChartOf } from "../ui/src/views/chart/shifted-log.ts"
import { layoutBarChart } from "../ui/src/views/chart/svg-chart-layout.ts"
import { placeTooltip } from "../ui/src/views/chart/tooltip-placement.ts"
import { effectTest } from "./run.ts"

const sampleComparison: BarChart = {
  id: "left:runtimeSec",
  title: "Runtime",
  xLabel: "Sweep",
  yLabel: "Mean",
  format: "seconds",
  bars: [
    {
      label: "v1",
      value: 12,
      valueLabel: "12.0s",
      details: [
        { label: "Median", value: "10.0s" },
        { label: "Jobs averaged", value: "40" },
      ],
      box: Option.none(),
    },
    {
      label: "v2",
      value: 8,
      valueLabel: "8.0s",
      details: [],
      box: Option.none(),
    },
  ],
}

const tooltipLocator = Locator.attr("data-tooltip", "true")

describe("SVG bar chart layout", () => {
  it("expands the left margin for wider Y tick labels and uses 10px font below 360px", () => {
    const smallTicks = layoutBarChart(
      [{ label: "a", value: 4, valueLabel: "4", details: [], box: Option.none() }],
      "count",
      480,
    )
    const wideTicks = layoutBarChart(
      [{ label: "a", value: 125_000, valueLabel: "125,000", details: [], box: Option.none() }],
      "count",
      480,
    )
    const compact = layoutBarChart(
      [{ label: "a", value: 4, valueLabel: "4", details: [], box: Option.none() }],
      "count",
      320,
    )

    expect(smallTicks.fontSize).toBe(11)
    expect(wideTicks.margin.left).toBeGreaterThan(smallTicks.margin.left)
    expect(compact.fontSize).toBe(10)
  })

  it("shows all X labels when they fit and thins colliding labels while keeping the ends", () => {
    const bars = Array.makeBy(8, (index) => ({
      label: `miplib-sweep-v${index + 1}`,
      value: index + 1,
      valueLabel: String(index + 1),
      details: [],
      box: Option.none(),
    }))

    const wide = layoutBarChart(bars, "count", 1200)
    expect(Array.every(wide.bars, (item) => item.showLabel)).toBe(true)

    const narrow = layoutBarChart(bars, "count", 320)
    const shown = pipe(
      narrow.bars,
      Array.filter((item) => item.showLabel),
      Array.map((item) => item.index),
    )
    expect(shown.length).toBeLessThan(8)
    expect(shown).toContain(0)
    expect(shown).toContain(7)
  })

  it("gives an empty chart a 0 to 1 axis and renders a single bar cleanly", () => {
    const empty = layoutBarChart([], "count", 480)
    expect(Array.map(empty.ticks, (tick) => tick.value)).toEqual([0, 1])
    expect(empty.bars).toEqual([])

    const single = layoutBarChart(
      [{ label: "only", value: 5, valueLabel: "5", details: [], box: Option.none() }],
      "count",
      480,
    )
    expect(single.bars).toHaveLength(1)
    expect(single.bars[0]?.showLabel).toBe(true)
    expect(single.bars[0]?.barHeight).toBeGreaterThan(0)
  })

  it("keeps bar heights non-negative and spans negative values across a zero baseline", () => {
    const layout = layoutBarChart(
      [
        { label: "neg", value: -5, valueLabel: "-5", details: [], box: Option.none() },
        { label: "pos", value: 10, valueLabel: "10", details: [], box: Option.none() },
      ],
      "number",
      480,
    )
    const [neg, pos] = layout.bars
    expect(layout.ticks[0]?.value).toBeLessThan(0)
    expect(layout.ticks.at(-1)?.value).toBeGreaterThan(0)
    expect(neg?.barHeight).toBeGreaterThan(0)
    expect(pos?.barHeight).toBeGreaterThan(0)
    expect(neg?.barTop).toBeGreaterThan(pos?.barTop ?? 0)
  })
})

describe("SVG box plot layout", () => {
  it("fits whiskers and the mean on the axis and orders the box top to bottom", () => {
    const box = Option.some({ low: 2, q1: 4, median: 5, q3: 7, high: 30, mean: 9 })
    const layout = layoutBarChart([{ label: "v1", value: 30, valueLabel: "5", details: [], box }], "number", 480)
    const laidOut = Option.getOrThrow(layout.bars[0]!.box)
    expect(layout.ticks.at(-1)?.value).toBeGreaterThanOrEqual(30)
    const ys = [laidOut.highY, laidOut.q3Y, laidOut.medianY, laidOut.q1Y, laidOut.lowY]
    expect(ys).toEqual(Array.sort(ys, Order.Number))
    expect(laidOut.meanY).toBeLessThan(laidOut.medianY)
  })
})

describe("SVG bar chart tooltip placement", () => {
  const bounds = { width: 560, height: 220 }
  const tip = { width: 140, height: 80 }

  it("places above the bar by default when it fits", () => {
    expect(placeTooltip({ x: 280, y: 120 }, tip, bounds)).toEqual({ placement: "top", left: 210, top: 30 })
  })

  it("flips below a tall bar when top overflows", () => {
    expect(placeTooltip({ x: 280, y: 20 }, tip, bounds)).toEqual({ placement: "bottom", left: 210, top: 30 })
  })

  it("falls back to right or left near horizontal edges", () => {
    expect(placeTooltip({ x: 20, y: 20 }, { width: 200, height: 120 }, bounds)).toEqual({
      placement: "right",
      left: 30,
      top: 8,
    })
    expect(placeTooltip({ x: 540, y: 120 }, tip, bounds)).toEqual({ placement: "left", left: 390, top: 80 })
  })

  it("clamps inside the 8px edge margin when no side fits without clipping", () => {
    const placed = placeTooltip({ x: 550, y: 20 }, { width: 200, height: 120 }, { width: 240, height: 150 })
    expect(placed.left).toBe(32)
    expect(placed.top).toBe(8)
  })
})

describe("SVG bar chart component", () => {
  effectTest(
    "shows on hover or keyboard focus, updates across bars, and hides on leave or Escape",
    function* () {
      const program = Effect.gen(function* () {
        const root = yield* TestHost.mount(SvgBarChartComponent, sampleComparison)
        const [firstBar, secondBar] = root.all(Locator.attr("role", "img"))
        if (firstBar === undefined || secondBar === undefined) {
          throw new Error("Expected two rendered bars")
        }

        expect(root.query(tooltipLocator)).toBeUndefined()

        Locator.fire(firstBar, "pointerenter")
        yield* TestHost.settle
        const firstTip = Locator.textOf(root.get(tooltipLocator))
        expect(firstTip).toContain("v1")
        expect(firstTip).toContain("Mean")
        expect(firstTip).toContain("12.0s")
        expect(firstTip).toContain("Median")

        // Moving directly to a second bar (even one with no extra details, like a histogram bin) switches the tooltip.
        Locator.fire(secondBar, "pointerenter")
        Locator.fire(firstBar, "pointerleave")
        yield* TestHost.settle
        const secondTip = Locator.textOf(root.get(tooltipLocator))
        expect(secondTip).toContain("v2")
        expect(secondTip).toContain("8.0s")

        // Escape dismisses a hovered tooltip too.
        Locator.fire(secondBar, "keydown", { key: "Escape" })
        yield* TestHost.settle
        expect(root.query(tooltipLocator)).toBeUndefined()

        // Mouse-click focus does not pin the tooltip; keyboard focus does, and Escape dismisses it.
        Locator.fire(firstBar, "focus", { focusVisible: false })
        yield* TestHost.settle
        expect(root.query(tooltipLocator)).toBeUndefined()

        Locator.fire(firstBar, "focus", { focusVisible: true })
        yield* TestHost.settle
        expect(Locator.textOf(root.get(tooltipLocator))).toContain("v1")

        Locator.fire(firstBar, "keydown", { key: "Escape" })
        yield* TestHost.settle
        expect(root.query(tooltipLocator)).toBeUndefined()
      }).pipe(Effect.scoped, Effect.provide(TestHost.layer()))

      yield* program
    },
  )

  effectTest("renders empty charts and duplicate bar/detail labels without key collisions", function* () {
    const duplicateChart: BarChart = {
      id: "dup",
      title: "Duplicates",
      xLabel: "Group",
      yLabel: "Mean",
      format: "number",
      bars: [
        { label: "same", value: 1, valueLabel: "1", details: [{ label: "Mean", value: "1.0" }], box: Option.none() },
        { label: "same", value: 2, valueLabel: "2", details: [], box: Option.none() },
      ],
    }

    const program = Effect.gen(function* () {
      const emptyRoot = yield* TestHost.mount(SvgBarChartComponent, { ...duplicateChart, bars: [] })
      expect(emptyRoot.all(Locator.attr("role", "img"))).toHaveLength(0)

      const dupRoot = yield* TestHost.mount(SvgBarChartComponent, duplicateChart)
      const [first, second] = dupRoot.all(Locator.attr("role", "img"))
      if (first === undefined || second === undefined) {
        throw new Error("Expected two rendered bars")
      }
      Locator.fire(second, "pointerenter")
      yield* TestHost.settle
      expect(first.attrs?.["data-active"]).toBe("false")
      expect(second.attrs?.["data-active"]).toBe("true")
      expect(Locator.textOf(dupRoot.get(tooltipLocator))).toContain("2")
    }).pipe(Effect.scoped, Effect.provide(TestHost.layer()))

    yield* program
  })
})

const boxBar = (label: string, low: number, high: number) => ({
  label,
  value: high,
  valueLabel: "",
  details: [],
  box: Option.some({ low, q1: low, median: low, q3: high, high, mean: high }),
})

describe("shifted log scale", () => {
  it("plots log(1 + v) on round ticks from zero to past the largest value", () => {
    const chart = shiftedLogChartOf({ ...sampleComparison, bars: [boxBar("small", 0, 0.022), boxBar("large", 1, 2400)] })
    expect(Option.getOrThrow(chart.bars[1]!.box).high).toBeCloseTo(Math.log1p(2400))
    // The tooltips keep the original values.
    expect(chart.bars[0]?.details).toEqual([])
    const ticks = chart.yTicks ?? []
    expect(ticks[0]?.label).toBe("0.00s")
    expect(ticks.at(-1)?.value).toBeCloseTo(Math.log1p(3000))
    expect(ticks.length).toBeGreaterThanOrEqual(4)
    // The SVG renderer spans exactly the chart's ticks.
    const layout = layoutBarChart(chart.bars, chart.format, 480, Option.fromUndefinedOr(chart.yTicks))
    expect(Array.map(layout.ticks, (tick) => tick.label)).toEqual(Array.map(ticks, (tick) => tick.label))
  })

  it("keeps fine ticks for values below one", () => {
    const ticks = shiftedLogChartOf({ ...sampleComparison, bars: [boxBar("a", 0.001, 0.022)] }).yTicks ?? []
    expect(Array.map(ticks, (tick) => tick.label)).toEqual(["0.00s", "0.01s", "0.02s", "0.03s"])
  })
})
