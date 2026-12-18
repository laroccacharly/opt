import { Option } from "effect"
import type { Html } from "effect/ui/html"

import { formatClock, orBlank } from "./format.ts"

export interface SweepTimesProps {
  readonly startedAt: Option.Option<string>
  // None while the sweep still has jobs to finish.
  readonly finishedAt: Option.Option<string>
}

const finishedText = (finishedAt: Option.Option<string>) =>
  Option.match(finishedAt, {
    onNone: () => "",
    onSome: (timestamp) => `, finished ${formatClock(timestamp)}`,
  })

export const SweepTimes = <M>(h: Html.H<M>, props: SweepTimesProps) =>
  h.p
    .class("sweep-times")
    .children(`Started ${orBlank(formatClock)(props.startedAt)}${finishedText(props.finishedAt)}`)
