import { Array, Option, String } from "effect"

import { type ColumnFormat, type ColumnId, type Job, type JobColumnSpec, jobColumnSpecs } from "#shared"
import {
  formatClock,
  formatDateTime,
  formatEnum,
  formatGap,
  formatInteger,
  formatLimit,
  formatNumber,
  formatRuntime,
  formatSeconds,
  formatYesNo,
  orBlank,
} from "./format.ts"

export interface JobColumn extends JobColumnSpec {
  readonly kind: "text" | "numeric" | "status"
  readonly cell: (job: Job, now: number) => string
}

// Any field's value; the annotation's format already matches the field's type.
type FieldValue = Job[ColumnId]

type Cell = (value: FieldValue, job: Job, now: number) => string

const unwrap = (value: FieldValue): Option.Option<string | number | boolean> => {
  if (Option.isOption(value)) {
    return value
  }
  return Option.some(value)
}

const numberOf = (value: FieldValue): Option.Option<number> =>
  Option.filter(unwrap(value), (present): present is number => typeof present === "number")

const stringOf = (value: FieldValue): Option.Option<string> =>
  Option.filter(unwrap(value), (present): present is string => typeof present === "string")

const booleanOf = (value: FieldValue): Option.Option<boolean> =>
  Option.filter(unwrap(value), (present): present is boolean => typeof present === "boolean")

const cells: { readonly [F in ColumnFormat]: Cell } = {
  text: (value) => Option.getOrElse(stringOf(value), () => ""),
  enum: (value) => orBlank(formatEnum)(stringOf(value)),
  status: (value) => Option.getOrElse(stringOf(value), () => ""),
  name: (_, job) => Option.getOrElse(job.instance, () => job.ref),
  clock: (value) => orBlank(formatClock)(stringOf(value)),
  datetime: (value) => orBlank(formatDateTime)(stringOf(value)),
  number: (value) => orBlank(formatNumber)(numberOf(value)),
  integer: (value) => orBlank(formatInteger)(numberOf(value)),
  gap: (value) => orBlank(formatGap)(numberOf(value)),
  seconds: (value) => orBlank(formatSeconds)(numberOf(value)),
  limit: (value) => orBlank(formatLimit)(numberOf(value)),
  runtime: (_, job, now) => formatRuntime(job, now),
  yesno: (value) => orBlank(formatYesNo)(booleanOf(value)),
}

const kinds: { readonly [F in ColumnFormat]: JobColumn["kind"] } = {
  text: "text",
  enum: "text",
  status: "status",
  name: "text",
  clock: "numeric",
  datetime: "numeric",
  number: "numeric",
  integer: "numeric",
  gap: "numeric",
  seconds: "numeric",
  limit: "numeric",
  runtime: "numeric",
  yesno: "text",
}

const columnOf = (spec: JobColumnSpec): JobColumn => ({
  ...spec,
  kind: kinds[spec.format],
  cell: (job, now) => cells[spec.format](job[spec.id], job, now),
})

export const jobColumns: ReadonlyArray<JobColumn> = Array.map(jobColumnSpecs, columnOf)

// The shown columns in catalog order, whatever order they were picked in.
export const shownColumnsOf = (ids: ReadonlyArray<ColumnId>): ReadonlyArray<JobColumn> =>
  Array.filter(jobColumns, (column) => column.locked === true || ids.includes(column.id))

const matchesSearch = (column: JobColumn, needle: string) =>
  String.includes(String.toLowerCase(column.label), needle) || String.includes(String.toLowerCase(column.group), needle)

export const columnsMatching = (search: string): ReadonlyArray<JobColumn> => {
  const needle = String.toLowerCase(String.trim(search))
  if (needle === "") {
    return jobColumns
  }
  return Array.filter(jobColumns, (column) => matchesSearch(column, needle))
}
