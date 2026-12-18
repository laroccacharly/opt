import { Array } from "effect"
import type { Html } from "effect/ui/html"

import { ariaBoolean } from "../aria.ts"
import { type ChartRenderer, chartRenderers, rendererLabels } from "./renderer.ts"

export interface RendererToggleProps<M> {
  readonly renderer: ChartRenderer
  readonly onPick: (renderer: ChartRenderer) => M
}

export const RendererToggle = <M>(h: Html.H<M>, props: RendererToggleProps<M>) =>
  h.div.class("renderer-toggle").attr("role", "group").attr("aria-label", "Chart renderer").children(
    Array.map(chartRenderers, (renderer) =>
      h.button
        .key(renderer)
        .attr("type", "button")
        .attr("aria-pressed", ariaBoolean(props.renderer === renderer))
        .class("renderer-option")
        .on("click", props.onPick(renderer))
        .children(rendererLabels[renderer]),
    ),
  )
