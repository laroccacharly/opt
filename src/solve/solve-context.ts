import { Effect, type Option, type Scope } from "effect"

import type { DataSourceName } from "#shared/constants"
import type { Job } from "#shared/job"
import type { DecodedParameters } from "#shared/parameters"

import type { SolverRunError } from "../errors.ts"
import type { NativeLib } from "../ffi/abi.ts"
import { type HighsHandle, createHighs } from "../ffi/highs.ts"
import type { DecodedCscModel } from "../schema.ts"
import { type SolveMetricsDraft, emptySolveMetrics } from "./metrics.ts"

// Where the model comes from, as data, so loading it needs no closure.
export type ModelInput =
  | { readonly kind: "mps"; readonly path: string }
  | { readonly kind: "csc"; readonly matrix: DecodedCscModel }

// A source job's row and, when it saved one, its solution vector and, for an LP solve, its
// reduced costs; read by the worker from the source's solution file before the solve.
export interface SourceResult {
  readonly row: Job
  readonly colValues: Option.Option<Float64Array>
  readonly reducedCosts: Option.Option<Float64Array>
}

// The source results a job reads, by data source name; a name is absent when the source sweep
// has no job for the instance or the heuristic does not need it.
export type SolveSources = { readonly [Name in DataSourceName]?: SourceResult }

// One solve's state. Every step of the solve, heuristic hooks included, takes it as input.
export interface SolveContext {
  readonly handle: HighsHandle
  readonly parameters: DecodedParameters
  readonly model: ModelInput
  readonly sources: SolveSources
  // Each step fills in its own fields.
  readonly metrics: SolveMetricsDraft
}

// The scope frees the HiGHS instance.
export const makeSolveContext = (
  lib: NativeLib,
  parameters: DecodedParameters,
  model: ModelInput,
  sources: SolveSources,
): Effect.Effect<SolveContext, SolverRunError, Scope.Scope> =>
  createHighs(lib).pipe(
    Effect.map((handle): SolveContext => ({ handle, parameters, model, sources, metrics: emptySolveMetrics() })),
  )
