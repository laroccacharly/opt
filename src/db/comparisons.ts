import { Array, Effect, Match, Option, Order, pipe, Record, Schema } from "effect"
import { SqlClient, type SqlError } from "effect/sql"

import type { ColumnFormat } from "#shared/column"
import {
  type ComparableMetric,
  type Comparison,
  type ComparisonQuery,
  type SweepAverage,
  type SweepOrders,
  type ValueFormat,
  metricAnnotationOf,
} from "#shared/comparison"
import { sweepAverageOf } from "./averages.ts"
import { columnName } from "./columns.ts"

// Booleans are stored as bits, so they read as 0 and 1 and average to a rate.
const SweepValueRow = Schema.Struct({
  sweepId: Schema.String,
  name: Schema.String,
  value: Schema.OptionFromNullOr(Schema.Finite),
})

type SweepValueRow = typeof SweepValueRow.Type

const decodeSweepValueRows = Schema.decodeUnknownEffect(Schema.Array(SweepValueRow))

// Ordered sweeps first, by their order; the rest after them. Then by name, the label the chart shows,
// then by id so equal names keep a stable order.
const chartOrder = (orders: SweepOrders) =>
  Order.combineAll([
    Order.mapInput(Order.Number, (sweep: SweepAverage) => orders[sweep.sweepId] ?? Number.POSITIVE_INFINITY),
    Order.mapInput(Order.String, (sweep: SweepAverage) => sweep.name),
    Order.mapInput(Order.String, (sweep: SweepAverage) => sweep.sweepId),
  ])

const valueFormatOf = (format: ColumnFormat): ValueFormat =>
  Match.value(format).pipe(
    Match.whenOr("seconds", "runtime", "limit", (): ValueFormat => "seconds"),
    Match.when("gap", (): ValueFormat => "gap"),
    Match.when("yesno", (): ValueFormat => "rate"),
    Match.whenOr("number", "integer", "text", "enum", "status", "name", "clock", "datetime", (): ValueFormat => "number"),
    Match.exhaustive,
  )

// Every job of the picked sweeps, with or without the metric; a sweep without jobs has no rows.
const sweepValues = Effect.fn("db.comparisons.sweepValues")(function* (
  metric: ComparableMetric,
  sweepIds: ReadonlyArray<string>,
): Effect.fn.Return<ReadonlyArray<SweepValueRow>, SqlError.SqlError | Schema.SchemaError, SqlClient.SqlClient> {
  const sql = yield* SqlClient.SqlClient
  const rows = yield* sql`
    SELECT jobs.sweep_id AS sweepId, COALESCE(sweeps.name, jobs.sweep_id) AS name, jobs.${sql(columnName(metric))} AS value
    FROM jobs
    LEFT JOIN sweeps ON sweeps.id = jobs.sweep_id
    WHERE ${sql.in("jobs.sweep_id", sweepIds)}
  `
  return yield* decodeSweepValueRows(rows)
})

// The box draws from P10 up, and the mean is never below the smallest value.
const isShiftedLogScalable = (sweeps: ReadonlyArray<SweepAverage>) =>
  Array.every(sweeps, (sweep) =>
    Array.every([sweep.p10, sweep.mean], (value) => Option.isNone(value) || value.value > -1),
  )

const comparisonOf = (
  metric: ComparableMetric,
  orders: SweepOrders,
  rows: ReadonlyArray<SweepValueRow>,
): Comparison => {
  const annotation = metricAnnotationOf(metric)
  const format = valueFormatOf(annotation.format)
  const bySweep = Array.groupBy(rows, (row) => row.sweepId)
  const sweeps = pipe(
      Record.keys(bySweep),
      Array.map((sweepId) => {
        const sweepRows = bySweep[sweepId]!
        return sweepAverageOf(sweepId, sweepRows[0]!.name, Array.map(sweepRows, (row) => row.value))
      }),
    Array.sort(chartOrder(orders)),
  )
  return {
    metric,
    title: `${annotation.label} by sweep`,
    format,
    sweeps,
    shiftedLogScalable: isShiftedLogScalable(sweeps),
  }
}

const comparisonFor = (metric: ComparableMetric, query: ComparisonQuery) => {
  if (query.sweepIds.length === 0) {
    return Effect.succeed(comparisonOf(metric, query.orders ?? {}, []))
  }
  return sweepValues(metric, query.sweepIds).pipe(Effect.map((rows) => comparisonOf(metric, query.orders ?? {}, rows)))
}

// Picked sweeps that hold no job, such as deleted ones, are left out.
export const listComparisons = (
  query: ComparisonQuery,
): Effect.Effect<ReadonlyArray<Comparison>, SqlError.SqlError | Schema.SchemaError, SqlClient.SqlClient> =>
  Effect.forEach(query.metrics, (metric) => comparisonFor(metric, query), { concurrency: 1 })
