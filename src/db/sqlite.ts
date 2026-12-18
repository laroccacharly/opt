import { SqliteClient, SqliteMigrator } from "@effect/sql-sqlite-bun"
import { Context, Effect, FileSystem, Layer } from "effect"
import { Reactivity } from "effect/reactivity"
import { SqlClient } from "effect/sql"

import { Paths } from "../paths.ts"

const migrationsLayer = Layer.effectDiscard(
  Effect.gen(function* () {
    const paths = yield* Paths
    yield* SqliteMigrator.run({ loader: SqliteMigrator.fromFileSystem(paths.migrationsDir) })
  }),
)

const parentDirectoryLayer = (filename: string) =>
  Layer.effectDiscard(
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const paths = yield* Paths
      yield* fs.makeDirectory(paths.dirname(filename), { recursive: true })
    }),
  )

const migratedLayer = (filename: string) =>
  migrationsLayer.pipe(Layer.provideMerge(SqliteClient.layer({ filename, create: true })))

export const makeDbLayer = (filename: string) => migratedLayer(filename).pipe(Layer.provide(parentDirectoryLayer(filename)))

export const memoryDbLayer = migratedLayer(":memory:")

// No migrator: an ad-hoc reader must never change the schema under a running server.
export const readonlyDbLayer = Layer.effectContext(
  Effect.gen(function* () {
    const paths = yield* Paths
    const client = yield* SqliteClient.make({ filename: paths.defaultDbPath, readonly: true })
    return Context.make(SqliteClient.SqliteClient, client).pipe(Context.add(SqlClient.SqlClient, client))
  }),
).pipe(Layer.provide(Reactivity.layer))
