import { Option, Schema } from "effect"

import type { InvalidSolveArgumentError } from "#shared/errors"
import { JobStatus } from "#shared/job-status"
import { SolveStatus } from "#shared/metrics"

// The messages a job's error column records when it never finished.
export const CANCELLED_ERROR = "Job cancelled"
export const ORPHANED_ERROR = "Server stopped before the job finished"

export const HighsErrorStatus = Schema.Literals([
  "load_error",
  "model_error",
  "presolve_error",
  "solve_error",
  "postsolve_error",
])

export type HighsErrorStatus = typeof HighsErrorStatus.Type

export class NativeLibraryNotCompiledError extends Schema.TaggedError<
  NativeLibraryNotCompiledError,
  { readonly brand: unique symbol }
>()("NativeLibraryNotCompiledError", { path: Schema.String }) {
  override get message(): string {
    return `Native library not compiled yet at ${this.path}. Run "bun run compile" first.`
  }
}

export class NativeLibraryLoadError extends Schema.TaggedError<
  NativeLibraryLoadError,
  { readonly brand: unique symbol }
>()("NativeLibraryLoadError", {
  path: Schema.String,
  cause: Schema.String,
}) {}

export class SolverOptionError extends Schema.TaggedError<
  SolverOptionError,
  { readonly brand: unique symbol }
>()("SolverOptionError", { option: Schema.String, value: Schema.String }) {
  override get message(): string {
    return `HiGHS rejected option ${this.option} = ${this.value}`
  }
}

export class ModelLoadError extends Schema.TaggedError<
  ModelLoadError,
  { readonly brand: unique symbol }
>()("ModelLoadError", { path: Schema.String }) {}

export class ModelPassError extends Schema.TaggedError<
  ModelPassError,
  { readonly brand: unique symbol }
>()("ModelPassError", {}) {
  override get message(): string {
    return "HiGHS rejected the CSC model (check for duplicate matrix entries or invalid model data)"
  }
}

export class SolverRunError extends Schema.TaggedError<
  SolverRunError,
  { readonly brand: unique symbol }
>()("SolverRunError", {}) {
  override get message(): string {
    return "HiGHS returned an error while running the solver"
  }
}

export class SolverInfoError extends Schema.TaggedError<
  SolverInfoError,
  { readonly brand: unique symbol }
>()("SolverInfoError", {}) {
  override get message(): string {
    return "HiGHS failed to report solution info"
  }
}

export class FixColumnsError extends Schema.TaggedError<
  FixColumnsError,
  { readonly brand: unique symbol }
>()("FixColumnsError", { count: Schema.Int }) {
  override get message(): string {
    return `HiGHS rejected fixing ${this.count} columns to zero`
  }
}

export class StartSolutionError extends Schema.TaggedError<
  StartSolutionError,
  { readonly brand: unique symbol }
>()("StartSolutionError", { numCol: Schema.Int }) {
  override get message(): string {
    return `HiGHS rejected a starting solution of ${this.numCol} columns`
  }
}

export class HighsModelError extends Schema.TaggedError<
  HighsModelError,
  { readonly brand: unique symbol }
>()("HighsModelError", { status: HighsErrorStatus }) {}

export class ObjectiveMismatchError extends Schema.TaggedError<
  ObjectiveMismatchError,
  { readonly brand: unique symbol }
>()("ObjectiveMismatchError", {
  reported: Schema.Finite,
  computed: Schema.Option(Schema.Finite),
}) {
  override get message(): string {
    const computed = Option.match(this.computed, { onNone: () => "missing", onSome: (value) => `${value}` })
    return `HiGHS reported objective ${this.reported}, but c·x + offset of its returned solution is ${computed}`
  }
}

export class SourceJobMissingError extends Schema.TaggedError<
  SourceJobMissingError,
  { readonly brand: unique symbol }
>()("SourceJobMissingError", { source: Schema.String, sourceSweepId: Schema.String }) {
  override get message(): string {
    return `No "${this.source}" source job for this instance: sweep "${this.sourceSweepId}" does not list it`
  }
}

export class SourceJobNoSolutionError extends Schema.TaggedError<
  SourceJobNoSolutionError,
  { readonly brand: unique symbol }
>()("SourceJobNoSolutionError", {
  source: Schema.String,
  ref: Schema.String,
  status: JobStatus,
  solveStatus: Schema.Option(SolveStatus),
}) {
  override get message(): string {
    const solveStatus = Option.getOrElse(this.solveStatus, () => "none")
    return `The "${this.source}" source job "${this.ref}" has no saved solution (status: ${this.status}, solve status: ${solveStatus})`
  }
}

export class SourceSolutionLengthError extends Schema.TaggedError<
  SourceSolutionLengthError,
  { readonly brand: unique symbol }
>()("SourceSolutionLengthError", {
  ref: Schema.String,
  expected: Schema.Int,
  actual: Schema.Int,
}) {
  override get message(): string {
    return `Source solution "${this.ref}" has ${this.actual} columns, expected ${this.expected}`
  }
}

export class SourceJobNoReducedCostsError extends Schema.TaggedError<
  SourceJobNoReducedCostsError,
  { readonly brand: unique symbol }
>()("SourceJobNoReducedCostsError", { ref: Schema.String }) {
  override get message(): string {
    return `Source job "${this.ref}" saved no reduced costs; lp-rank needs an LP solve that writes them`
  }
}

export class ParquetReadError extends Schema.TaggedError<
  ParquetReadError,
  { readonly brand: unique symbol }
>()("ParquetReadError", { cause: Schema.String }) {
  override get message(): string {
    return `Invalid Parquet file: ${this.cause}`
  }
}

export class SolutionFileDecodeError extends Schema.TaggedError<
  SolutionFileDecodeError,
  { readonly brand: unique symbol }
>()("SolutionFileDecodeError", {
  path: Schema.String,
  cause: Schema.String,
}) {
  override get message(): string {
    return `Failed to decode solution file ${this.path}: ${this.cause}`
  }
}

export class WorkerTimeoutError extends Schema.TaggedError<
  WorkerTimeoutError,
  { readonly brand: unique symbol }
>()("WorkerTimeoutError", { limitSec: Schema.Finite }) {
  override get message(): string {
    return `Worker timed out after ${this.limitSec}s`
  }
}

export class WorkerExitError extends Schema.TaggedError<
  WorkerExitError,
  { readonly brand: unique symbol }
>()("WorkerExitError", {
  code: Schema.Int,
  stderr: Schema.String,
}) {
  override get message(): string {
    if (this.stderr.length === 0) {
      return `Worker exited with code ${this.code}`
    }
    return `Worker exited with code ${this.code}: ${this.stderr}`
  }
}

export class WorkerOutputDecodeError extends Schema.TaggedError<
  WorkerOutputDecodeError,
  { readonly brand: unique symbol }
>()("WorkerOutputDecodeError", {
  stdout: Schema.String,
  cause: Schema.String,
}) {
  override get message(): string {
    return `Worker produced invalid output: ${this.cause}`
  }
}

export class MiplibDownloadTimeoutError extends Schema.TaggedError<
  MiplibDownloadTimeoutError,
  { readonly brand: unique symbol }
>()("MiplibDownloadTimeoutError", {
  url: Schema.String,
  timeout: Schema.String,
}) {
  override get message(): string {
    return `Timed out downloading ${this.url} after ${this.timeout}`
  }
}

export class MiplibExtractTimeoutError extends Schema.TaggedError<
  MiplibExtractTimeoutError,
  { readonly brand: unique symbol }
>()("MiplibExtractTimeoutError", {
  archivePath: Schema.String,
  timeout: Schema.String,
}) {
  override get message(): string {
    return `Timed out extracting ${this.archivePath} after ${this.timeout}`
  }
}

export class MiplibExtractError extends Schema.TaggedError<
  MiplibExtractError,
  { readonly brand: unique symbol }
>()("MiplibExtractError", {
  archivePath: Schema.String,
  code: Schema.Int,
  stderr: Schema.String,
}) {
  override get message(): string {
    if (this.stderr.length === 0) {
      return `Failed to extract ${this.archivePath} (exit code ${this.code})`
    }
    return `Failed to extract ${this.archivePath} (exit code ${this.code}): ${this.stderr}`
  }
}

export class MiplibEmptyArchiveError extends Schema.TaggedError<
  MiplibEmptyArchiveError,
  { readonly brand: unique symbol }
>()("MiplibEmptyArchiveError", {
  archivePath: Schema.String,
}) {
  override get message(): string {
    return `Extracted MIPLIB archive ${this.archivePath} contained no .mps.gz or .mps files`
  }
}

export { MiplibNotSetupError } from "#shared/errors"

export class SweepFileNotFoundError extends Schema.TaggedError<
  SweepFileNotFoundError,
  { readonly brand: unique symbol }
>()("SweepFileNotFoundError", {
  path: Schema.String,
}) {
  override get message(): string {
    return `Sweep file not found: ${this.path}`
  }
}

export class SweepFileLoadError extends Schema.TaggedError<
  SweepFileLoadError,
  { readonly brand: unique symbol }
>()("SweepFileLoadError", {
  path: Schema.String,
  cause: Schema.String,
}) {
  override get message(): string {
    return `Failed to load sweep file ${this.path}: ${this.cause}`
  }
}

export class SweepNotFoundError extends Schema.TaggedError<
  SweepNotFoundError,
  { readonly brand: unique symbol }
>()("SweepNotFoundError", {
  id: Schema.String,
  path: Schema.String,
}) {
  override get message(): string {
    return `Sweep "${this.id}" not found in ${this.path}`
  }
}

export class MiplibInstanceNotFoundError extends Schema.TaggedError<
  MiplibInstanceNotFoundError,
  { readonly brand: unique symbol }
>()("MiplibInstanceNotFoundError", {
  instance: Schema.String,
  instancesDir: Schema.String,
}) {
  override get message(): string {
    return `MIPLIB instance "${this.instance}" not found in ${this.instancesDir}`
  }
}

export type NativeLoadError = NativeLibraryNotCompiledError | NativeLibraryLoadError

export type NativeSolveError =
  | InvalidSolveArgumentError
  | SolverOptionError
  | ModelLoadError
  | ModelPassError
  | SolverRunError
  | SolverInfoError
  | FixColumnsError
  | StartSolutionError
  | HighsModelError
  | ObjectiveMismatchError
  | SourceJobMissingError
  | SourceJobNoSolutionError
  | SourceSolutionLengthError
  | SourceJobNoReducedCostsError

export type WorkerError = WorkerTimeoutError | WorkerExitError | WorkerOutputDecodeError

export type MiplibSetupError =
  | MiplibDownloadTimeoutError
  | MiplibExtractTimeoutError
  | MiplibExtractError
  | MiplibEmptyArchiveError

export class UiBuildError extends Schema.TaggedError<
  UiBuildError,
  { readonly brand: unique symbol }
>()("UiBuildError", {
  entry: Schema.String,
  logs: Schema.String,
}) {
  override get message(): string {
    return `Failed to build the UI from ${this.entry}:\n${this.logs}`
  }
}

// Defects: each means a bug in opt or the bridge rather than a failure a caller can handle.

export class NativeArgumentsRejectedError extends Schema.TaggedError<
  NativeArgumentsRejectedError,
  { readonly brand: unique symbol }
>()("NativeArgumentsRejectedError", {}) {
  override get message(): string {
    return "Native solver rejected arguments after schema validation"
  }
}

export class UnexpectedBridgeCodeError extends Schema.TaggedError<
  UnexpectedBridgeCodeError,
  { readonly brand: unique symbol }
>()("UnexpectedBridgeCodeError", { code: Schema.Int }) {
  override get message(): string {
    return `Unexpected native bridge error code: ${this.code}`
  }
}

export class NullHighsVersionError extends Schema.TaggedError<
  NullHighsVersionError,
  { readonly brand: unique symbol }
>()("NullHighsVersionError", {}) {
  override get message(): string {
    return "HiGHS returned a null version string"
  }
}

export class MissingInsertedJobError extends Schema.TaggedError<
  MissingInsertedJobError,
  { readonly brand: unique symbol }
>()("MissingInsertedJobError", { ref: Schema.String }) {
  override get message(): string {
    return `Missing inserted job row for ref ${this.ref}`
  }
}

export class MissingJobRefError extends Schema.TaggedError<
  MissingJobRefError,
  { readonly brand: unique symbol }
>()("MissingJobRefError", {}) {
  override get message(): string {
    return "A job that writes its solution must have a ref"
  }
}
