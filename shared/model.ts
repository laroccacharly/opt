import { Schema, String } from "effect"

export const ModelPath = Schema.NonEmptyString.check(
  Schema.makeFilter(
    (value) => !String.includes(value, "\0") || "Model path must be a non-empty string without NUL characters",
  ),
)
