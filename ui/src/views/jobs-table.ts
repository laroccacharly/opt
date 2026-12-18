import { Array, Option } from "effect"
import type { Html } from "effect/ui/html"

import type { ColumnId, Job, SortColumn } from "#shared"
import { ariaBoolean } from "./aria.ts"
import type { JobColumn } from "./job-columns.ts"
import { JobDetailsRow } from "./job-details.ts"
import { Notice } from "./notice.ts"

export interface JobsTableProps<M> {
  readonly jobs: ReadonlyArray<Job>
  readonly columns: ReadonlyArray<JobColumn>
  readonly sort: SortColumn
  readonly descending: boolean
  readonly expanded: Option.Option<string>
  // For how long running jobs have run.
  readonly now: number
  readonly onSort: (column: SortColumn) => M
  readonly onToggle: (ref: string) => M
  readonly onHide: (column: ColumnId) => M
}

const ariaSort = <M>(column: SortColumn, props: JobsTableProps<M>) => {
  if (column !== props.sort) {
    return "none"
  }
  if (props.descending) {
    return "descending"
  }
  return "ascending"
}

const HeaderLabel = <M>(h: Html.H<M>, column: JobColumn, props: JobsTableProps<M>) =>
  Option.match(column.sort, {
    onNone: () => h.span.class("header-label").children(column.label),
    onSome: (sort) =>
      h.button.attr("type", "button").class("sort-button").on("click", props.onSort(sort)).children(column.label),
  })

const HideButton = <M>(h: Html.H<M>, column: JobColumn, props: JobsTableProps<M>) => {
  if (column.locked === true) {
    return false
  }
  return h.button
    .attrs({ type: "button", class: "hide-column", title: `Hide ${column.label}`, "aria-label": `Hide ${column.label}` })
    .on("click", props.onHide(column.id))
    .children("×")
}

const HeaderCell = <M>(h: Html.H<M>, column: JobColumn, props: JobsTableProps<M>) => {
  const cell = h.th
    .key(column.id)
    .attr("scope", "col")
    .class(`cell-${column.kind}`)
    .children(h.span.class("header").children(HeaderLabel(h, column, props), HideButton(h, column, props)))
  return Option.match(column.sort, {
    onNone: () => cell,
    onSome: (sort) => cell.attr("aria-sort", ariaSort(sort, props)),
  })
}

const isExpanded = <M>(job: Job, props: JobsTableProps<M>): boolean =>
  Option.isSome(props.expanded) && props.expanded.value === job.ref

const JobRow = <M>(h: Html.H<M>, job: Job, props: JobsTableProps<M>) =>
  h.tr
    .key(job.ref)
    .class("job-row", `status-${job.status}`)
    .attr("tabindex", "0")
    .attr("aria-expanded", ariaBoolean(isExpanded(job, props)))
    .on("click", props.onToggle(job.ref))
    .children(
      Array.map(props.columns, (column) =>
        h.td.key(column.id).class(`cell-${column.kind}`, `col-${column.id}`).children(column.cell(job, props.now)),
      ),
    )

const rowsOf = <M>(h: Html.H<M>, job: Job, props: JobsTableProps<M>) => {
  if (isExpanded(job, props)) {
    return [JobRow(h, job, props), JobDetailsRow(h, job, props.columns.length)]
  }
  return [JobRow(h, job, props)]
}

// Renders the jobs in the order given.
export const JobsTable = <M>(h: Html.H<M>, props: JobsTableProps<M>) => {
  if (props.jobs.length === 0) {
    return Notice(h, "No jobs match these filters.")
  }
  return h.div.class("table-scroll").children(
    h.table.class("jobs").children(
      h.thead(h.tr(Array.map(props.columns, (column) => HeaderCell(h, column, props)))),
      h.tbody(Array.flatMap(props.jobs, (job) => rowsOf(h, job, props))),
    ),
  )
}
