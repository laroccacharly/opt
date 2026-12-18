import { Array, Effect } from "effect"
import { parquetMetadata, parquetRead } from "hyparquet"

import { ParquetReadError } from "../errors.ts"

const toArrayBuffer = (bytes: Uint8Array): ArrayBuffer =>
  bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer

// Whether the file's schema has a top-level column of that name.
export const hasParquetColumn = (bytes: Uint8Array, column: string): Effect.Effect<boolean, ParquetReadError> =>
  Effect.try({
    try: () => Array.some(parquetMetadata(toArrayBuffer(bytes)).schema, (element) => element.name === column),
    catch: (cause) => new ParquetReadError({ cause: String(cause) }),
  })

// hyparquet's Promise API, wrapped once: one numeric column of a Parquet file as doubles.
export const readParquetDoubleColumn = Effect.fn("adapters.parquet.readParquetDoubleColumn")(function* (
  bytes: Uint8Array,
  column: string,
): Effect.fn.Return<Float64Array, ParquetReadError> {
  const file = toArrayBuffer(bytes)
  const values = yield* Effect.try({
    try: () => new Float64Array(Number(parquetMetadata(file).num_rows)),
    catch: (cause) => new ParquetReadError({ cause: String(cause) }),
  })
  yield* Effect.tryPromise({
    try: () =>
      parquetRead({
        file,
        columns: [column],
        onChunk: ({ columnData, rowStart }) => values.set(Float64Array.from(columnData, Number), rowStart),
      }),
    catch: (cause) => new ParquetReadError({ cause: String(cause) }),
  })
  return values
})
