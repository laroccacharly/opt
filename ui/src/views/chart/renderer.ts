import { Schema } from "effect"

// What draws the charts: TanStack Charts, or plain SVG built with `h`.
export const ChartRenderer = Schema.Literals(["tanstack", "svg"])

export type ChartRenderer = typeof ChartRenderer.Type

export const chartRenderers: ReadonlyArray<ChartRenderer> = ChartRenderer.literals

export const rendererLabels: Readonly<Record<ChartRenderer, string>> = {
  tanstack: "TanStack",
  svg: "SVG",
}
