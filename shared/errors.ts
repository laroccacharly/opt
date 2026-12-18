import { Schema } from "effect"

// Errors that cross the API, so the server and every client share one definition.

export class InvalidSolveArgumentError extends Schema.TaggedError<
  InvalidSolveArgumentError,
  { readonly brand: unique symbol }
>()("InvalidSolveArgumentError", { message: Schema.String }) {}

export class InvalidJobThreadsError extends Schema.TaggedError<
  InvalidJobThreadsError,
  { readonly brand: unique symbol }
>()("InvalidJobThreadsError", {
  requested: Schema.Int,
  maxCores: Schema.Int,
}) {
  override get message(): string {
    return `Job requested ${this.requested} threads, but allowed range is 1..${this.maxCores}`
  }
}

export class JobNotFoundError extends Schema.TaggedError<
  JobNotFoundError,
  { readonly brand: unique symbol }
>()("JobNotFoundError", { ref: Schema.String }) {
  override get message(): string {
    return `Job not found: ${this.ref}`
  }
}

export class JobsActiveError extends Schema.TaggedError<
  JobsActiveError,
  { readonly brand: unique symbol }
>()("JobsActiveError", { active: Schema.Int }) {
  override get message(): string {
    return `${this.active} jobs are queued or running; prune once they finish`
  }
}

export class OptRequestError extends Schema.TaggedError<
  OptRequestError,
  { readonly brand: unique symbol }
>()("OptRequestError", {
  endpoint: Schema.String,
  cause: Schema.String,
}) {
  override get message(): string {
    return `The opt server did not answer ${this.endpoint}: ${this.cause}`
  }
}

export class InvalidSweepDefinitionError extends Schema.TaggedError<
  InvalidSweepDefinitionError,
  { readonly brand: unique symbol }
>()("InvalidSweepDefinitionError", {
  message: Schema.String,
}) {}

export class DuplicateSweepIdError extends Schema.TaggedError<
  DuplicateSweepIdError,
  { readonly brand: unique symbol }
>()("DuplicateSweepIdError", {
  sweepId: Schema.String,
}) {
  override get message(): string {
    return `Duplicate sweep id in request: ${this.sweepId}`
  }
}

export class UnknownMiplibInstanceError extends Schema.TaggedError<
  UnknownMiplibInstanceError,
  { readonly brand: unique symbol }
>()("UnknownMiplibInstanceError", {
  instance: Schema.String,
}) {
  override get message(): string {
    return `Unknown MIPLIB instance: ${this.instance}`
  }
}

export class ModelFileNotFoundError extends Schema.TaggedError<
  ModelFileNotFoundError,
  { readonly brand: unique symbol }
>()("ModelFileNotFoundError", {
  path: Schema.String,
}) {
  override get message(): string {
    return `Model file not found: ${this.path}`
  }
}

export class MiplibNotSetupError extends Schema.TaggedError<
  MiplibNotSetupError,
  { readonly brand: unique symbol }
>()("MiplibNotSetupError", {
  dir: Schema.String,
}) {
  override get message(): string {
    return `MIPLIB data not found in ${this.dir}. Run "opt miplib setup" first.`
  }
}

export class UnknownSourceSweepError extends Schema.TaggedError<
  UnknownSourceSweepError,
  { readonly brand: unique symbol }
>()("UnknownSourceSweepError", {
  sweepId: Schema.String,
  source: Schema.String,
  sourceSweepId: Schema.String,
}) {
  override get message(): string {
    return `Sweep "${this.sweepId}" reads the "${this.source}" source, but its sweep "${this.sourceSweepId}" is not in the sweep file`
  }
}

export class AmbiguousSourceSweepError extends Schema.TaggedError<
  AmbiguousSourceSweepError,
  { readonly brand: unique symbol }
>()("AmbiguousSourceSweepError", {
  sweepId: Schema.String,
  model: Schema.optionalKey(Schema.String),
}) {
  override get message(): string {
    if (this.model === undefined) {
      return `Source sweep "${this.sweepId}" must declare one parameter set, so it has one job per instance`
    }
    return `Source sweep "${this.sweepId}" has more than one job for model "${this.model}"`
  }
}

export class SourceSweepNeedsSourceError extends Schema.TaggedError<
  SourceSweepNeedsSourceError,
  { readonly brand: unique symbol }
>()("SourceSweepNeedsSourceError", {
  sweepId: Schema.String,
  source: Schema.String,
}) {
  override get message(): string {
    return `Source sweep "${this.sweepId}" uses a heuristic that reads the "${this.source}" source; a source sweep must read none`
  }
}
