import { Array, Option, pipe } from "effect"
import type { Html } from "effect/ui/html"

import { type JobStatus, type StatusCounts, jobStatuses } from "#shared"
import { ariaBoolean } from "./aria.ts"
import { formatInteger } from "./format.ts"

export interface StatusBarProps<M> {
  readonly counts: StatusCounts
  readonly active: Option.Option<JobStatus>
  readonly onPick: (status: JobStatus) => M
}

const totalOf = (counts: StatusCounts) =>
  Array.reduce(jobStatuses, 0, (sum, status) => sum + counts[status])

// Each status keeps a sliver, so a single job still shows.
const Segment = <M>(h: Html.H<M>, status: JobStatus, count: number) =>
  h.span
    .key(status)
    .class("bar-segment", `status-${status}`)
    .style({ flexGrow: String(count), flexBasis: "3px" })

const LegendButton = <M>(h: Html.H<M>, status: JobStatus, props: StatusBarProps<M>) =>
  h.button
    .key(status)
    .attr("type", "button")
    .attr("aria-pressed", ariaBoolean(Option.isSome(props.active) && props.active.value === status))
    .class("legend-item", `status-${status}`)
    .on("click", props.onPick(status))
    .children(
      h.span.class("legend-swatch"),
      h.span.class("legend-count").children(formatInteger(props.counts[status])),
      h.span.class("legend-label").children(status),
    )

export const StatusBarLoading = <M>(h: Html.H<M>) =>
  h.section.class("status-bar").children(h.p.class("muted").children("Loading counts…"))

// The sweep at a glance: one bar split by status, whose legend picks a status.
export const StatusBar = <M>(h: Html.H<M>, props: StatusBarProps<M>) => {
  const { counts } = props
  const total = totalOf(counts)
  return h.section.class("status-bar").attr("aria-label", "Jobs by status").children(
    h.div.class("bar").attr("role", "img").attr("aria-label", `${total} jobs`).children(
      pipe(
        jobStatuses,
        Array.filter((status) => counts[status] > 0),
        Array.map((status) => Segment(h, status, counts[status])),
      ),
    ),
    h.div.class("legend").children(
      Array.map(jobStatuses, (status) => LegendButton(h, status, props)),
      h.span.class("legend-total").children(`${formatInteger(total)} jobs`),
    ),
  )
}
