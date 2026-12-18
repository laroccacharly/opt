import { Option } from "effect"
import type { Html } from "effect/ui/html"

import type { Job } from "#shared"
import { formatDateTime, formatSeconds, formatYesNo, orBlank } from "./format.ts"

const Detail = <M>(h: Html.H<M>, label: string, value: string) => {
  if (value === "") {
    return false
  }
  return h.div.key(label).class("detail").children(h.dt(label), h.dd(value))
}

const ErrorText = <M>(h: Html.H<M>, error: Option.Option<string>) =>
  Option.match(error, {
    onNone: () => false as const,
    onSome: (text) => h.pre.class("error-text").children(text),
  })

// The row under an expanded job, spanning every column.
export const JobDetailsRow = <M>(h: Html.H<M>, job: Job, columnCount: number) =>
  h.tr.key(`${job.ref}:detail`).class("detail-row").children(
    h.td.attr("colspan", String(columnCount)).children(
      h.dl.class("details").children(
        Detail(h, "Ref", job.ref),
        Detail(h, "Source refs", Option.getOrElse(job.sourceRefs, () => "")),
        Detail(h, "Sweep", Option.getOrElse(job.sweepId, () => "")),
        Detail(h, "Started", orBlank(formatDateTime)(job.startedAt)),
        Detail(h, "Completed", orBlank(formatDateTime)(job.completedAt)),
        Detail(h, "Load time", orBlank(formatSeconds)(job.loadTimeSec)),
        Detail(h, "Has solution", orBlank(formatYesNo)(job.hasSolution)),
        Detail(h, "Solution saved", orBlank(formatYesNo)(job.solutionSaved)),
        Detail(h, "Save time", orBlank(formatSeconds)(job.solutionSaveSec)),
      ),
      ErrorText(h, job.error),
    ),
  )
