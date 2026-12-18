import { Array, Effect, FileSystem, Option, Path, type PlatformError, pipe, Record } from "effect"
import { parquetWriteBuffer } from "hyparquet-writer"

import type { SolveStatus } from "#shared/metrics"

import { hasParquetColumn, readParquetDoubleColumn } from "../adapters/parquet.ts"
import { type ParquetReadError, SolutionFileDecodeError } from "../errors.ts"

// Stored in the Parquet footer so a solution file can be read on its own.
export interface SolutionFileMetadata {
  readonly ref: string
  readonly sweepId: Option.Option<string>
  readonly instance: Option.Option<string>
  readonly status: Option.Option<SolveStatus>
  readonly objective: Option.Option<number>
  readonly highsVersion: string
}

// A solution vector and, for an LP solve, its reduced costs, one entry per column.
export interface SolutionVectors {
  readonly colValues: Float64Array
  readonly reducedCosts: Option.Option<Float64Array>
}

const REDUCED_COST_COLUMN = "reduced_cost"

const columnIndices = (numCol: number): Int32Array => {
  const indices = new Int32Array(numCol)
  for (let col = 0; col < numCol; col++) {
    indices[col] = col
  }
  return indices
}

const footerEntry = (
  key: string,
  value: string | Option.Option<string | number>,
): Option.Option<{ readonly key: string; readonly value: string }> => {
  if (typeof value === "string") {
    return Option.some({ key, value })
  }
  return Option.map(value, (present) => ({ key, value: String(present) }))
}

const footerMetadata = (metadata: SolutionFileMetadata) =>
  pipe(
    Record.toEntries(metadata),
    Array.map(([key, value]) => footerEntry(key, value)),
    Array.getSomes,
  )

const reducedCostColumn = (reducedCosts: Option.Option<Float64Array>) =>
  Option.match(reducedCosts, {
    onNone: () => [],
    onSome: (data) => [{ name: REDUCED_COST_COLUMN, data, type: "DOUBLE" as const, nullable: false }],
  })

// One row per column: `col_index` (int32), `value` (double) and, when the solve has duals,
// `reduced_cost` (double).
export const encodeSolutionFile = (vectors: SolutionVectors, metadata: SolutionFileMetadata): Uint8Array =>
  new Uint8Array(
    parquetWriteBuffer({
      columnData: [
        { name: "col_index", data: columnIndices(vectors.colValues.length), type: "INT32", nullable: false },
        { name: "value", data: vectors.colValues, type: "DOUBLE", nullable: false },
        ...reducedCostColumn(vectors.reducedCosts),
      ],
      kvMetadata: footerMetadata(metadata),
    }),
  )

// Written next to its final name and renamed, so a killed worker never leaves a partial file.
export const writeSolutionFile = Effect.fn("worker.solution-file.writeSolutionFile")(function* (
  path: string,
  vectors: SolutionVectors,
  metadata: SolutionFileMetadata,
): Effect.fn.Return<void, PlatformError.PlatformError, FileSystem.FileSystem | Path.Path> {
  const fs = yield* FileSystem.FileSystem
  const pathService = yield* Path.Path
  const bytes = encodeSolutionFile(vectors, metadata)
  const partialPath = `${path}.partial`
  yield* fs.makeDirectory(pathService.dirname(path), { recursive: true })
  yield* fs.writeFile(partialPath, bytes)
  yield* fs.rename(partialPath, path)
})

const readReducedCosts = Effect.fn("worker.solution-file.readReducedCosts")(function* (
  bytes: Uint8Array,
): Effect.fn.Return<Option.Option<Float64Array>, ParquetReadError> {
  if (!(yield* hasParquetColumn(bytes, REDUCED_COST_COLUMN))) {
    return Option.none()
  }
  const values = yield* readParquetDoubleColumn(bytes, REDUCED_COST_COLUMN)
  return Option.some(values)
})

// Rows are written in column order, so each column alone is a vector indexed by column.
export const readSolutionFile = Effect.fn("worker.solution-file.readSolutionFile")(function* (
  path: string,
): Effect.fn.Return<SolutionVectors, SolutionFileDecodeError | PlatformError.PlatformError, FileSystem.FileSystem> {
  const fs = yield* FileSystem.FileSystem
  const bytes = yield* fs.readFile(path)
  return yield* Effect.all(
    {
      colValues: readParquetDoubleColumn(bytes, "value"),
      reducedCosts: readReducedCosts(bytes),
    },
    { concurrency: 1 },
  ).pipe(Effect.mapError((cause) => new SolutionFileDecodeError({ path, cause: cause.message })))
})
