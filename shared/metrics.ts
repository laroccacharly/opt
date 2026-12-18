import { Array, Option, Record, Schema, Struct } from "effect"

import { column, plainValues } from "./column.ts"

// What HiGHS reports about a finished solve.
export const SolveStatus = Schema.Literals([
  "optimal",
  "infeasible",
  "unbounded",
  "unbounded_or_infeasible",
  "time_limit",
  "iteration_limit",
  "solution_limit",
  "empty",
  "unknown",
])

export type SolveStatus = typeof SolveStatus.Type

export const ObjectiveSense = Schema.Literals(["minimize", "maximize"])

export type ObjectiveSense = typeof ObjectiveSense.Type

// Every metric a job records, flat, as its SQLite codec. The rest of the stack derives from this:
// the `Job` fields, the worker's output, the select list, the sort keys and the reset to null.
// Each metric is a nullable `jobs` column named after its key in snake_case.
// The `column` annotation is how the metric shows in the UI's jobs table.
// To add one: an entry here, an `ALTER TABLE jobs ADD COLUMN` migration, and the worker filling it in,
// or, for a metric that compares jobs on the same instance, the server's relative metrics refresh.
export const metricColumns = {
  solveStatus: column(Schema.OptionFromNullOr(SolveStatus), { label: "Outcome", group: "Outcome", format: "enum", default: true }),
  optimal: column(Schema.OptionFromNullOr(Schema.BooleanFromBit), { label: "Optimal", group: "Outcome", format: "yesno" }),
  hasSolution: column(Schema.OptionFromNullOr(Schema.BooleanFromBit), { label: "Has solution", group: "Outcome", format: "yesno" }),
  objectiveValue: column(Schema.OptionFromNullOr(Schema.Finite), { label: "Objective", group: "Outcome", format: "number", default: true }),
  objectiveSense: column(Schema.OptionFromNullOr(ObjectiveSense), { label: "Sense", group: "Outcome", format: "enum" }),
  dualBound: column(Schema.OptionFromNullOr(Schema.Finite), { label: "Dual bound", group: "Outcome", format: "number", default: true }),
  mipGap: column(Schema.OptionFromNullOr(Schema.Finite), { label: "Gap", group: "Outcome", format: "gap", default: true }),
  // The best objective any job found on the instance; the server keeps it and the gap below current.
  bestKnownObjective: column(Schema.OptionFromNullOr(Schema.Finite), { label: "Best known", group: "Outcome", format: "number" }),
  primalGap: column(Schema.OptionFromNullOr(Schema.Finite), { label: "Primal gap", group: "Outcome", format: "gap", default: true }),
  loadTimeSec: column(Schema.OptionFromNullOr(Schema.Finite), { label: "Load time", group: "Timing", format: "seconds" }),
  // The heuristic's presolve hook, whatever it solved; HiGHS's runtime counts it too.
  presolveTimeSec: column(Schema.OptionFromNullOr(Schema.Finite), { label: "Presolve time", group: "Timing", format: "seconds" }),
  runtimeSec: column(Schema.OptionFromNullOr(Schema.Finite), { label: "Runtime", group: "Timing", format: "runtime", default: true }),
  mipNodeCount: column(Schema.OptionFromNullOr(Schema.Int), { label: "Nodes", group: "Search", format: "integer", default: true }),
  lpLowerBound: column(Schema.OptionFromNullOr(Schema.Finite), { label: "LP bound", group: "Outcome", format: "number" }),
  lpTimeSec: column(Schema.OptionFromNullOr(Schema.Finite), { label: "LP time", group: "Timing", format: "seconds" }),
  numZero: column(Schema.OptionFromNullOr(Schema.Int), { label: "Zeroed vars", group: "Search", format: "integer" }),
  numFixed: column(Schema.OptionFromNullOr(Schema.Int), { label: "Fixed vars", group: "Search", format: "integer" }),
  zeroRatio: column(Schema.OptionFromNullOr(Schema.Finite), { label: "Zero ratio", group: "Solution", format: "number" }),
  solutionSaved: column(Schema.OptionFromNullOr(Schema.BooleanFromBit), { label: "Solution saved", group: "Solution", format: "yesno" }),
  solutionSaveSec: column(Schema.OptionFromNullOr(Schema.Finite), { label: "Save time", group: "Solution", format: "seconds" }),
}

export type MetricKey = keyof typeof metricColumns

// Relative metrics: set by the server by comparing every job on the same instance, never by the worker.
// They change after a job ends, as other jobs on its instance finish or are pruned.
export const relativeMetricKeys = ["bestKnownObjective", "primalGap"] as const

export const metricKeys = Struct.keys(metricColumns)

export const Metrics = plainValues(metricColumns)

export type Metrics = typeof Metrics.Type

// What a worker reports about its own solve.
export const WorkerMetrics = Metrics.mapFields(Struct.omit(relativeMetricKeys))

export type WorkerMetrics = typeof WorkerMetrics.Type

// A job before anything is recorded.
export const emptyMetrics = Record.fromEntries(Array.map(metricKeys, (key) => [key, Option.none()])) as {
  readonly [K in MetricKey]: Option.Option<never>
}

// What a refresh of the relative metrics changed: the jobs whose values moved, on how many instances.
export const RelativeMetricsRefresh = Schema.Struct({ instances: Schema.Int, jobs: Schema.Int })

export type RelativeMetricsRefresh = typeof RelativeMetricsRefresh.Type

// Stored as SQLite values, booleans as bits.
export const MetricsRow = Schema.Struct(metricColumns)
