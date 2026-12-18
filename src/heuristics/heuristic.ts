import type { Effect } from "effect"

import type { DataSourceName } from "#shared/constants"

import type { NativeSolveError } from "../errors.ts"
import type { SolveContext } from "../solve/solve-context.ts"

// An algorithm wrapped around a HiGHS solve. The solver calls its hooks; it never asks which
// heuristic it runs. A hook gets the solve's context like every other step, but should only
// change the loaded model and fill in its own metrics, not load or run the main solve.
export interface Heuristic {
  // The kinds of data it reads, each from its source sweep's job for the same instance.
  readonly needs: ReadonlyArray<DataSourceName>
  // Runs once the model is loaded and the options set, right before the main solve.
  readonly presolve: (context: SolveContext) => Effect.Effect<void, NativeSolveError>
}
