import { Effect, Schema } from "effect"
import { SqlClient, type SqlError } from "effect/sql"

// The value types SQLite can store in a cell.
const SqliteValueSchema = Schema.Union([
  Schema.String,
  Schema.Finite,
  Schema.BigInt,
  Schema.instanceOf(Uint8Array),
])

export type SqliteValue = typeof SqliteValueSchema.Type

const QueryRowSchema = Schema.Record(Schema.String, Schema.OptionFromNullOr(SqliteValueSchema))

export type QueryRow = typeof QueryRowSchema.Type

const decodeQueryRows = Schema.decodeUnknownEffect(Schema.Array(QueryRowSchema))

// The raw query comes straight from the user, so it runs unparameterised against a read-only client.
export const runRawQuery = Effect.fn("db.query.runRawQuery")(function* (
  query: string,
): Effect.fn.Return<ReadonlyArray<QueryRow>, SqlError.SqlError | Schema.SchemaError, SqlClient.SqlClient> {
  const sql = yield* SqlClient.SqlClient
  const rows = yield* sql.unsafe(query)
  return yield* decodeQueryRows(rows)
})
