import { Array, Option, Record } from "effect"

import { DATA_SOURCES, type DataSourceName } from "./constants.ts"

export const dataSourceNames: ReadonlyArray<DataSourceName> = Record.keys(DATA_SOURCES)

// The data source a sweep provides, when its id is one of `DATA_SOURCES`.
export const sourceProvidedBy = (sweepId: string): Option.Option<DataSourceName> =>
  Array.findFirst(dataSourceNames, (name) => DATA_SOURCES[name] === sweepId)

// Source sweeps run in phase 1, every other sweep in phase 2.
export const isSourceSweep = (sweepId: string): boolean => Option.isSome(sourceProvidedBy(sweepId))

// The entries present in a record keyed by data source name, in `DATA_SOURCES` order.
export const sourceEntries = <A>(
  sources: { readonly [Name in DataSourceName]?: A },
): ReadonlyArray<readonly [DataSourceName, A]> =>
  Array.flatMap(dataSourceNames, (name): ReadonlyArray<readonly [DataSourceName, A]> => {
    const value = sources[name]
    if (value === undefined) {
      return []
    }
    return [[name, value]]
  })
