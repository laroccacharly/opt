import { Effect } from "effect"

import type { DataSourceName } from "#shared/constants"

import type { Heuristic } from "./heuristic.ts"

// No heuristic: HiGHS solves the model as loaded.
export class PlainHighs implements Heuristic {
  readonly needs: ReadonlyArray<DataSourceName> = []
  readonly presolve = (): Effect.Effect<void> => Effect.void
}
