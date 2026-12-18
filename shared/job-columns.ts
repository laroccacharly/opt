import { Array, Option, Order, pipe, Schema, Struct } from "effect"

import { type ColumnAnnotation, columnGroups } from "./column.ts"
import { Job, SortColumn } from "./job.ts"

// One column per Job field, read from the field's `column` annotation.

export const ColumnId = Schema.Literals(Struct.keys(Job.fields))

export type ColumnId = typeof ColumnId.Type

export interface JobColumnSpec extends ColumnAnnotation {
  readonly id: ColumnId
  // Set exactly when the server can sort jobs by this field.
  readonly sort: Option.Option<SortColumn>
}

const sortOf = (id: ColumnId): Option.Option<SortColumn> => {
  if (Schema.is(SortColumn)(id)) {
    return Option.some(id)
  }
  return Option.none()
}

const annotationOf = (id: ColumnId) => Schema.resolveAnnotations(Job.fields[id])?.column

// A field without an annotation is no column; a test makes sure every field has one.
const specOf = (id: ColumnId): ReadonlyArray<JobColumnSpec> => {
  const annotation = annotationOf(id)
  if (annotation === undefined) {
    return []
  }
  return [{ ...annotation, id, sort: sortOf(id) }]
}

// Locked columns lead, then by group, each group in the schema's field order.
const rankOf = (spec: JobColumnSpec) => {
  if (spec.locked === true) {
    return -1
  }
  return columnGroups.indexOf(spec.group)
}

export const jobColumnSpecs: ReadonlyArray<JobColumnSpec> = pipe(
  ColumnId.literals,
  Array.flatMap(specOf),
  Array.sort(Order.mapInput(Order.Number, rankOf)),
)

export const defaultColumnIds: ReadonlyArray<ColumnId> = pipe(
  jobColumnSpecs,
  Array.filter((spec) => spec.default === true),
  Array.map((spec) => spec.id),
)
