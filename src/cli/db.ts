import { Clock, Console, Effect, Option } from "effect"
import { Argument, Command, Flag } from "effect/cli"

import { writeRowsCsv } from "../db/csv-export.ts"
import { runRawQuery } from "../db/query.ts"
import { readonlyDbLayer } from "../db/sqlite.ts"
import { Paths } from "../paths.ts"

const queryArg = Argument.String("query").pipe(Argument.withDescription("SQL query to run against the opt database"))

const outputFlag = Flag.String("output").pipe(
  Flag.withAlias("o"),
  Flag.optional,
  Flag.withDescription("CSV file to write; defaults to a timestamped file in /tmp/opt"),
)

const defaultOutputPath = Effect.gen(function* () {
  const paths = yield* Paths
  const now = yield* Clock.currentTimeMillis
  return paths.queryCsvPath(now)
})

const resolveOutputPath = (output: Option.Option<string>) =>
  Option.match(output, {
    onSome: Effect.succeed,
    onNone: () => defaultOutputPath,
  })

const dbSqlCommand = Command.make(
  "sql",
  { query: queryArg, output: outputFlag },
  Effect.fn("cli.db.sql")(function* ({ query, output }) {
    const rows = yield* runRawQuery(query)
    const path = yield* resolveOutputPath(output)
    yield* writeRowsCsv(path, rows)
    yield* Console.log(`${rows.length} rows written to ${path}`)
  }),
).pipe(
  // Only this command opens the database, read-only.
  Command.provide(readonlyDbLayer),
  Command.withDescription("Run a read-only SQL query on the opt database and write the result as CSV"),
  Command.withExamples([
    { command: 'opt db sql "SELECT * FROM jobs LIMIT 10"', description: "Export the first 10 jobs to /tmp/opt" },
  ]),
)

export const dbCommand = Command.make("db").pipe(
  Command.withDescription("Inspect the opt database"),
  Command.withSubcommands([dbSqlCommand]),
)
