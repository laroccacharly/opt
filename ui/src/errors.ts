import { Schema } from "effect"

export class AppElementMissingError extends Schema.TaggedError<
  AppElementMissingError,
  { readonly brand: unique symbol }
>()("AppElementMissingError", {}) {
  override get message(): string {
    return "index.html has no #app element"
  }
}
