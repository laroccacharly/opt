import { Array, Effect, FileSystem, Option, Path, type PlatformError, pipe, Record, Stream } from "effect"
import { Csv } from "effect/encoding"

import type { QueryRow, SqliteValue } from "./query.ts"

type CsvRecord = Record.ReadonlyRecord<string, string>

const cellToText = (cell: Option.Option<SqliteValue>): string =>
  Option.match(cell, {
    onNone: () => "",
    onSome: (value) => {
      if (value instanceof Uint8Array) {
        return Buffer.from(value).toString("hex")
      }
      return String(value)
    },
  })

const rowToCsvRecord = (row: QueryRow): CsvRecord =>
  pipe(
    Record.toEntries(row),
    Array.map(([column, value]) => [column, cellToText(value)] as const),
    Record.fromEntries,
  )

// SQLite returns no column names for an empty result, so an empty result yields an empty file.
const columnsOf = (rows: ReadonlyArray<QueryRow>): ReadonlyArray<string> => {
  const [first] = rows
  if (first === undefined) {
    return []
  }
  return Record.keys(first)
}

export const writeRowsCsv = Effect.fn("db.csv-export.writeRowsCsv")(function* (
  path: string,
  rows: ReadonlyArray<QueryRow>,
): Effect.fn.Return<void, PlatformError.PlatformError, FileSystem.FileSystem | Path.Path> {
  const fs = yield* FileSystem.FileSystem
  const pathService = yield* Path.Path
  yield* fs.makeDirectory(pathService.dirname(path), { recursive: true })
  const columns = columnsOf(rows)
  if (columns.length === 0) {
    return yield* fs.writeFileString(path, "")
  }
  yield* Stream.fromIterable(Array.map(rows, rowToCsvRecord)).pipe(
    Stream.pipeThroughChannel(Csv.encode({ columns, headers: true, newline: "\n" })),
    Stream.run(fs.sink(path)),
  )
})
