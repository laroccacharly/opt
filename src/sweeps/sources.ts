import { Array, Effect, Option } from "effect"

import { DATA_SOURCES, type DataSourceName } from "#shared/constants"
import { dataSourceNames, isSourceSweep } from "#shared/data-sources"
import {
  AmbiguousSourceSweepError,
  DuplicateSweepIdError,
  SourceSweepNeedsSourceError,
  UnknownSourceSweepError,
} from "#shared/errors"
import type { Parameters } from "#shared/parameters"
import type { SweepDefinition } from "#shared/sweep"

import { heuristicFor } from "../heuristics/registry.ts"

export type SweepSourcesError =
  | DuplicateSweepIdError
  | AmbiguousSourceSweepError
  | SourceSweepNeedsSourceError
  | UnknownSourceSweepError

// What the checks read of a sweep, decoded or as declared in a sweep file.
type SweepShape = Pick<SweepDefinition, "id" | "parameters">

type ParameterSet = Pick<Parameters, "heuristic">

const parameterSets = (sweep: SweepShape): ReadonlyArray<ParameterSet> => {
  if (sweep.parameters === undefined) {
    return [{}]
  }
  return Array.ensure(sweep.parameters)
}

// The sources a job with these parameters reads.
export const parameterNeeds = (parameters: ParameterSet): ReadonlyArray<DataSourceName> =>
  heuristicFor(parameters).needs

// Every source any of the sweep's parameter sets reads, in `DATA_SOURCES` order.
export const sweepNeeds = (sweep: SweepShape): ReadonlyArray<DataSourceName> => {
  const needed = new Set(Array.flatMap(parameterSets(sweep), parameterNeeds))
  return Array.filter(dataSourceNames, (name) => needed.has(name))
}

const checkUniqueIds = (sweeps: ReadonlyArray<SweepShape>): Effect.Effect<void, DuplicateSweepIdError> => {
  const seen = new Set<string>()
  for (const sweep of sweeps) {
    if (seen.has(sweep.id)) {
      return Effect.fail(new DuplicateSweepIdError({ sweepId: sweep.id }))
    }
    seen.add(sweep.id)
  }
  return Effect.void
}

// One parameter set, so each phase 2 job matches one source job; no needs, so phase 1 never
// waits on itself.
const checkSourceSweep = (
  sweep: SweepShape,
): Effect.Effect<void, AmbiguousSourceSweepError | SourceSweepNeedsSourceError> => {
  if (parameterSets(sweep).length > 1) {
    return Effect.fail(new AmbiguousSourceSweepError({ sweepId: sweep.id }))
  }
  const [need] = sweepNeeds(sweep)
  if (need !== undefined) {
    return Effect.fail(new SourceSweepNeedsSourceError({ sweepId: sweep.id, source: need }))
  }
  return Effect.void
}

// Expansion needs the source sweep's jobs to compute the reader's hashes.
const checkNeedsDeclared = (
  sweep: SweepShape,
  declaredIds: ReadonlySet<string>,
): Effect.Effect<void, UnknownSourceSweepError> => {
  const absent = Array.findFirst(sweepNeeds(sweep), (name) => !declaredIds.has(DATA_SOURCES[name]))
  if (Option.isNone(absent)) {
    return Effect.void
  }
  return Effect.fail(
    new UnknownSourceSweepError({ sweepId: sweep.id, source: absent.value, sourceSweepId: DATA_SOURCES[absent.value] }),
  )
}

const checkSweep = (
  sweep: SweepShape,
  declaredIds: ReadonlySet<string>,
): Effect.Effect<void, AmbiguousSourceSweepError | SourceSweepNeedsSourceError | UnknownSourceSweepError> => {
  if (isSourceSweep(sweep.id)) {
    return checkSourceSweep(sweep)
  }
  return checkNeedsDeclared(sweep, declaredIds)
}

// Checks the sweeps against `DATA_SOURCES` and orders them source sweeps first, keeping the
// declared order within each phase.
export const validateAndOrderSweeps = Effect.fn("sweeps.sources.validateAndOrderSweeps")(function* <
  S extends SweepShape,
>(sweeps: ReadonlyArray<S>): Effect.fn.Return<ReadonlyArray<S>, SweepSourcesError> {
  yield* checkUniqueIds(sweeps)
  const declaredIds = new Set(Array.map(sweeps, (sweep) => sweep.id))
  yield* Effect.forEach(sweeps, (sweep) => checkSweep(sweep, declaredIds), { concurrency: 1, discard: true })
  const sources = Array.filter(sweeps, (sweep) => isSourceSweep(sweep.id))
  const others = Array.filter(sweeps, (sweep) => !isSourceSweep(sweep.id))
  return [...sources, ...others]
})

// The target and the source sweeps its heuristics read, in file order.
export const selectWithSources = <S extends SweepShape>(
  sweeps: ReadonlyArray<S>,
  target: SweepShape,
): ReadonlyArray<S> => {
  const wanted = new Set([target.id, ...Array.map(sweepNeeds(target), (name) => DATA_SOURCES[name])])
  return Array.filter(sweeps, (sweep) => wanted.has(sweep.id))
}
