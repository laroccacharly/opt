import { Array, String } from "effect"
import type { Html } from "effect/ui/html"

import { type ColumnGroup, type ColumnId, columnGroups } from "#shared"
import { ariaBoolean } from "./aria.ts"
import { type JobColumn, columnsMatching, jobColumns, shownColumnsOf } from "./job-columns.ts"

export interface ColumnPickerProps<M> {
  readonly shown: ReadonlyArray<ColumnId>
  readonly open: boolean
  readonly search: string
  readonly onToggleOpen: (open: boolean) => M
  readonly onSearch: (value: string) => M
  readonly onSetColumn: (column: ColumnId, shown: boolean) => M
  readonly onShowColumns: (columns: ReadonlyArray<ColumnId>) => M
  readonly onHideColumns: (columns: ReadonlyArray<ColumnId>) => M
  readonly onReset: () => M
}

const PANEL_ID = "column-picker"

const isShown = (column: JobColumn, shown: ReadonlyArray<ColumnId>) =>
  column.locked === true || shown.includes(column.id)

const idsOf = (columns: ReadonlyArray<JobColumn>) => Array.map(columns, (column) => column.id)

const unlocked = (columns: ReadonlyArray<JobColumn>) => Array.filter(columns, (column) => column.locked !== true)

const Option = <M>(h: Html.H<M>, column: JobColumn, props: ColumnPickerProps<M>) =>
  h.label
    .key(column.id)
    .class("picker-option")
    .children(
      h.input
        .attr("type", "checkbox")
        .checked(isShown(column, props.shown))
        .disabled(column.locked === true)
        .on("change", ({ checked }) => props.onSetColumn(column.id, checked)),
      h.span.children(column.label),
    )

// Shows every listed column of the group, or hides them when all are shown already.
const GroupToggle = <M>(h: Html.H<M>, columns: ReadonlyArray<JobColumn>, props: ColumnPickerProps<M>) => {
  const toggleable = unlocked(columns)
  if (toggleable.length === 0) {
    return false
  }
  if (Array.every(toggleable, (column) => isShown(column, props.shown))) {
    return h.button.attr("type", "button").class("link-button").on("click", props.onHideColumns(idsOf(toggleable))).children("Hide all")
  }
  return h.button.attr("type", "button").class("link-button").on("click", props.onShowColumns(idsOf(toggleable))).children("Show all")
}

const Group = <M>(h: Html.H<M>, group: ColumnGroup, columns: ReadonlyArray<JobColumn>, props: ColumnPickerProps<M>) => {
  const shownCount = Array.filter(columns, (column) => isShown(column, props.shown)).length
  return h.fieldset.key(group).class("picker-group").children(
    h.legend.class("picker-group-head").children(
      h.span.class("picker-group-name").children(group),
      h.span.class("picker-group-count").children(`${shownCount}/${columns.length}`),
      GroupToggle(h, columns, props),
    ),
    h.div.class("picker-options").children(Array.map(columns, (column) => Option(h, column, props))),
  )
}

const Groups = <M>(h: Html.H<M>, listed: ReadonlyArray<JobColumn>, props: ColumnPickerProps<M>) => {
  if (listed.length === 0) {
    return h.p.class("picker-empty").children(`No column matches “${String.trim(props.search)}”.`)
  }
  return h.div.class("picker-groups").children(
    Array.map(columnGroups, (group) => {
      const columns = Array.filter(listed, (column) => column.group === group)
      if (columns.length === 0) {
        return false
      }
      return Group(h, group, columns, props)
    }),
  )
}

const bulkScopeOf = (search: string) => {
  if (String.trim(search) === "") {
    return "all"
  }
  return "matches"
}

const BulkActions = <M>(h: Html.H<M>, listed: ReadonlyArray<JobColumn>, props: ColumnPickerProps<M>) => {
  const scope = bulkScopeOf(props.search)
  return h.div.class("picker-actions").children(
    h.button.attr("type", "button").class("chip-button").on("click", props.onShowColumns(idsOf(unlocked(listed)))).children(`Show ${scope}`),
    h.button.attr("type", "button").class("chip-button").on("click", props.onHideColumns(idsOf(unlocked(listed)))).children(`Hide ${scope}`),
    h.button.attr("type", "button").class("chip-button").on("click", props.onReset()).children("Reset"),
  )
}

const Panel = <M>(h: Html.H<M>, props: ColumnPickerProps<M>) => {
  const listed = columnsMatching(props.search)
  return h.div
    .attrs({
      id: PANEL_ID,
      class: "picker-panel",
      role: "dialog",
      "aria-label": "Choose table columns",
      style: `position-anchor: --${PANEL_ID}`,
    })
    .popover("auto", props.open)
    .on("toggle", ({ open }) => props.onToggleOpen(open))
    .children(
      h.div.class("picker-head").children(
        h.input
          .attrs({ type: "search", placeholder: "Find a column", autocomplete: "off", autofocus: "", "aria-label": "Find a column" })
          .value(props.search)
          .on("input", ({ value }) => props.onSearch(value)),
        BulkActions(h, listed, props),
      ),
      Groups(h, listed, props),
    )
}

// A button showing how many columns are on, opening a searchable, grouped checklist of them all.
export const ColumnPicker = <M>(h: Html.H<M>, props: ColumnPickerProps<M>) =>
  h.div.class("field column-picker").children(
    h.span.class("field-label").children("Columns"),
    h.button
      .attrs({
        type: "button",
        class: "picker-trigger",
        popovertarget: PANEL_ID,
        "aria-haspopup": "dialog",
        "aria-expanded": ariaBoolean(props.open),
        style: `anchor-name: --${PANEL_ID}`,
      })
      .children(
        h.span.children(`${shownColumnsOf(props.shown).length} of ${jobColumns.length} shown`),
        h.span.class("chevron").attr("aria-hidden", "true").children("▾"),
      ),
    Panel(h, props),
  )
