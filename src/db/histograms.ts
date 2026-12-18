import { Array, Effect, Option, Schema } from "effect"
import { SqlClient, type SqlError } from "effect/sql"

import { CLOSED_GAP_TOLERANCE } from "#shared/constants"
import type { JobScope } from "#shared/sweep"
import type { Histogram } from "#shared/histogram"
import type { MetricKey } from "#shared/metrics"
import { columnName } from "./columns.ts"
import { resolveScope } from "./jobs.ts"

// A bin holds the values up to its bound, above the previous bin's.
interface BinSpec {
  readonly label: string
  readonly upTo: number
}

interface HistogramSpec {
  readonly id: string
  readonly title: string
  readonly axisLabel: string
  readonly metric: MetricKey
  readonly bins: ReadonlyArray<BinSpec>
}

// The last bin of each is unbounded, so every value has a bin.
const histogramSpecs: ReadonlyArray<HistogramSpec> = [
  {
    id: "mipGap",
    title: "Jobs by MIP gap",
    axisLabel: "MIP gap",
    metric: "mipGap",
    bins: [
      { label: "0%", upTo: CLOSED_GAP_TOLERANCE },
      { label: "≤ 1%", upTo: 0.01 },
      { label: "1–10%", upTo: 0.1 },
      { label: "10–100%", upTo: 1 },
      { label: "> 100%", upTo: Number.POSITIVE_INFINITY },
    ],
  },
  {
    id: "runtimeSec",
    title: "Jobs by runtime",
    axisLabel: "Runtime",
    metric: "runtimeSec",
    bins: [
      { label: "≤ 1s", upTo: 1 },
      { label: "1–10s", upTo: 10 },
      { label: "10s–1m", upTo: 60 },
      { label: "1–5m", upTo: 300 },
      { label: "> 5m", upTo: Number.POSITIVE_INFINITY },
    ],
  },
]

const ValueRow = Schema.Struct({ value: Schema.Finite })
const decodeValueRows = Schema.decodeUnknownEffect(Schema.Array(ValueRow))

const binIndexes = (spec: HistogramSpec, values: ReadonlyArray<number>) =>
  Array.getSomes(Array.map(values, (value) => Array.findFirstIndex(spec.bins, (bin) => value <= bin.upTo)))

const histogramOf = (spec: HistogramSpec, values: ReadonlyArray<number>): Histogram => {
  const counts = Array.map(spec.bins, () => 0)
  for (const index of binIndexes(spec, values)) {
    counts[index]! += 1
  }
  return {
    id: spec.id,
    title: spec.title,
    axisLabel: spec.axisLabel,
    bins: Array.map(spec.bins, (bin, index) => ({ label: bin.label, count: counts[index]! })),
  }
}

// Jobs without the metric, such as failed or unsolved ones, are left out.
const metricValues = Effect.fn("db.histograms.metricValues")(function* (
  spec: HistogramSpec,
  sweepId: Option.Option<string>,
): Effect.fn.Return<ReadonlyArray<number>, SqlError.SqlError | Schema.SchemaError, SqlClient.SqlClient> {
  const sql = yield* SqlClient.SqlClient
  const column = sql(columnName(spec.metric))
  const clauses = [
    sql`${column} IS NOT NULL`,
    ...sweepId.pipe(
      Option.map((id) => sql`sweep_id = ${id}`),
      Option.toArray,
    ),
  ]
  const rows = yield* sql`SELECT ${column} AS value FROM jobs WHERE ${sql.and(clauses)}`
  const decoded = yield* decodeValueRows(rows)
  return Array.map(decoded, (row) => row.value)
})

const histogramsIn = (sweepId: Option.Option<string>) =>
  Effect.forEach(
    histogramSpecs,
    (spec) => metricValues(spec, sweepId).pipe(Effect.map((values) => histogramOf(spec, values))),
    { concurrency: 1 },
  )

// The scope's jobs counted by each metric; a scope without jobs gives empty bins.
export const listHistograms = (
  scope: JobScope,
): Effect.Effect<ReadonlyArray<Histogram>, SqlError.SqlError | Schema.SchemaError, SqlClient.SqlClient> =>
  resolveScope(scope).pipe(
    Effect.flatMap(
      Option.match({
        onNone: () => Effect.succeed(Array.map(histogramSpecs, (spec) => histogramOf(spec, []))),
        onSome: (inScope) => histogramsIn(inScope.sweepId),
      }),
    ),
  )
