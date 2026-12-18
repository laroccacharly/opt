import { type Option, Schema, Struct } from "effect"

// How a job field shows as a table column, annotated on the field itself.

export const columnGroups = ["Job", "Outcome", "Search", "Timing", "Settings", "Solution"] as const

export type ColumnGroup = (typeof columnGroups)[number]

type NumberFormat = "number" | "integer" | "gap" | "seconds" | "limit" | "runtime"
type FlagFormat = "yesno"
// `enum` spells out snake_case values; `name` is the instance, or the ref without one.
const textFormats = ["text", "enum", "status", "name", "clock", "datetime"] as const
type TextFormat = (typeof textFormats)[number]

export type ColumnFormat = NumberFormat | FlagFormat | TextFormat

// A text column holds a label, never a number.
export const isTextFormat = (format: ColumnFormat): format is TextFormat =>
  (textFormats as ReadonlyArray<ColumnFormat>).includes(format)

// A field's value type, whether or not it may be absent.
export type UnwrapOption<T> = T extends Option.Option<infer A> ? A : T

// The formats that can show a value of type T, so a field cannot pick a format for another type.
type FormatFor<T> = [UnwrapOption<T>] extends [number]
  ? NumberFormat
  : [UnwrapOption<T>] extends [boolean]
    ? FlagFormat
    : [UnwrapOption<T>] extends [string]
      ? TextFormat
      : never

export interface ColumnAnnotation {
  readonly label: string
  readonly group: ColumnGroup
  readonly format: ColumnFormat
  // Shown until the user picks other columns.
  readonly default?: true
  // Always shown: the row's name and its status stripe.
  readonly locked?: true
}

declare module "effect/Schema" {
  namespace Annotations {
    interface Annotations {
      readonly column?: ColumnAnnotation
    }
  }
}

export const column = <S extends Schema.Top>(
  schema: S,
  annotation: ColumnAnnotation & { readonly format: FormatFor<S["Type"]> },
) => schema.annotate({ column: annotation })

// Fields stored as SQLite values, as plain values for JSON and code: booleans rather than bits.
// The `column` annotations carry over.
export const plainValues = <const Fields extends Schema.Struct.Fields>(fields: Fields) =>
  Schema.Struct(Struct.map(fields, Schema.toType))
