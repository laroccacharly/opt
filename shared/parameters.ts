import { Array, Effect, Record, Schema, Struct } from "effect"

import { column } from "./column.ts"
import {
  DEFAULT_FIXING_RATIO,
  DEFAULT_JOB_TIME_LIMIT_SEC,
  DEFAULT_SEED,
  DEFAULT_SELECTION,
  MAX_JOB_THREADS,
} from "./constants.ts"

const PositiveFinite = Schema.Finite.check(Schema.isGreaterThan(0))
const NonNegativeFinite = Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0))
const ThreadCount = Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: MAX_JOB_THREADS }))
const Ratio = Schema.Finite.check(Schema.isBetween({ minimum: 0, maximum: 1 }))
const Seed = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0))
const PositiveInt = Schema.Int.check(Schema.isGreaterThanOrEqualTo(1))

export const HeuristicName = Schema.Literals(["relax-and-fix", "rins", "random-lns"])

export type HeuristicName = typeof HeuristicName.Type

// How relax-and-fix picks the zero columns it fixes: a seeded random sample, or the ones the LP
// holds at zero most firmly, ranked by |value| then |reduced cost|.
export const SelectionRule = Schema.Literals(["random", "lp-rank"])

export type SelectionRule = typeof SelectionRule.Type

// The HiGHS option a parameter sets. The worker sets it before HiGHS reads the model,
// or after for options like the solve clock, which must not count the read.
export interface HighsOption {
  readonly option: string
  readonly type: "bool" | "int" | "double"
  readonly afterLoad?: true
}

interface ParameterDefinition<Input extends Schema.Top, Column extends Schema.Top> {
  // The field as a job takes it, with its default.
  readonly input: Input
  // Stored as SQLite values, annotated as a column of the UI's jobs table.
  readonly column: Column
  // A parameter is in the input hash, null when unset. "whenSet" adds it only when it differs
  // from its default, so a new parameter leaves the hashes of existing jobs alone.
  readonly hash?: "whenSet"
}

interface HighsParameterDefinition<Input extends Schema.Top, Column extends Schema.Top>
  extends ParameterDefinition<Input, Column> {
  readonly highs: HighsOption
}

const parameter = <Input extends Schema.Top, Column extends Schema.Top>(
  definition: ParameterDefinition<Input, Column>,
) => definition

const highsParameter = <Input extends Schema.Top, Column extends Schema.Top>(
  definition: HighsParameterDefinition<Input, Column>,
) => definition

// The parameters HiGHS reads, each setting one HiGHS option.
export const highsParameterDefinitions = {
  threads: highsParameter({
    input: ThreadCount.pipe(Schema.withDecodingDefault(Effect.succeed(1))),
    column: column(Schema.OptionFromNullOr(Schema.Int), { label: "Threads", group: "Settings", format: "integer", default: true }),
    highs: { option: "threads", type: "int" },
  }),
  timeLimitSec: highsParameter({
    input: Schema.optional(PositiveFinite),
    column: column(Schema.OptionFromNullOr(Schema.Finite), { label: "Time limit", group: "Settings", format: "limit", default: true }),
    highs: { option: "time_limit", type: "double", afterLoad: true },
  }),
  mipRelGap: highsParameter({
    input: Schema.optional(NonNegativeFinite),
    column: column(Schema.OptionFromNullOr(Schema.Finite), { label: "Gap target", group: "Settings", format: "gap" }),
    highs: { option: "mip_rel_gap", type: "double" },
  }),
  relax: highsParameter({
    input: Schema.Boolean.pipe(Schema.withDecodingDefault(Effect.succeed(false))),
    column: column(Schema.OptionFromNullOr(Schema.BooleanFromBit), { label: "Relaxed", group: "Settings", format: "yesno" }),
    highs: { option: "solve_relaxation", type: "bool" },
  }),
  // Stops the MIP solve after this many improving solutions: 1 stops at the first feasible one,
  // with solve status "solution_limit".
  maxImprovingSols: highsParameter({
    input: Schema.optional(PositiveInt),
    column: column(Schema.OptionFromNullOr(Schema.Int), { label: "Max improving sols", group: "Settings", format: "integer" }),
    highs: { option: "mip_max_improving_sols", type: "int" },
    hash: "whenSet",
  }),
  // Share of the MIP search HiGHS spends in its primal heuristics rather than branching (HiGHS
  // default 0.05); raising it aims a first-feasible run at finding a solution sooner.
  mipHeuristicEffort: highsParameter({
    input: Schema.optional(Ratio),
    column: column(Schema.OptionFromNullOr(Schema.Finite), { label: "Heuristic effort", group: "Settings", format: "number" }),
    highs: { option: "mip_heuristic_effort", type: "double" },
    hash: "whenSet",
  }),
}

// The parameters the solver reads around HiGHS: an unset heuristic runs plain HiGHS. The ratio,
// seed and selection only mean something with a heuristic; the caller sets the ones that apply.
const heuristicParameterDefinitions = {
  heuristic: parameter({
    input: Schema.optional(HeuristicName),
    column: column(Schema.OptionFromNullOr(HeuristicName), { label: "Heuristic", group: "Settings", format: "text" }),
    hash: "whenSet",
  }),
  fixingRatio: parameter({
    input: Ratio.pipe(Schema.withDecodingDefault(Effect.succeed(DEFAULT_FIXING_RATIO))),
    column: column(Schema.OptionFromNullOr(Schema.Finite), { label: "Fixing ratio", group: "Settings", format: "number" }),
    hash: "whenSet",
  }),
  seed: parameter({
    input: Seed.pipe(Schema.withDecodingDefault(Effect.succeed(DEFAULT_SEED))),
    column: column(Schema.OptionFromNullOr(Schema.Int), { label: "Seed", group: "Settings", format: "integer" }),
    hash: "whenSet",
  }),
  selection: parameter({
    input: SelectionRule.pipe(Schema.withDecodingDefault(Effect.succeed(DEFAULT_SELECTION))),
    column: column(Schema.OptionFromNullOr(SelectionRule), { label: "Selection", group: "Settings", format: "text" }),
    hash: "whenSet",
  }),
}

// The parameters only the worker reads.
const workerParameterDefinitions = {
  // When the worker process is killed, so it must outlast HiGHS's own limit.
  jobTimeLimitSec: parameter({
    input: PositiveFinite.pipe(Schema.withDecodingDefault(Effect.succeed(DEFAULT_JOB_TIME_LIMIT_SEC))),
    column: column(Schema.OptionFromNullOr(Schema.Finite), { label: "Kill limit", group: "Settings", format: "limit" }),
  }),
  // Write the final solution to the job's Parquet file when there is a feasible one.
  writeSolution: parameter({
    input: Schema.Boolean.pipe(Schema.withDecodingDefault(Effect.succeed(true))),
    column: column(Schema.OptionFromNullOr(Schema.BooleanFromBit), { label: "Write solution", group: "Solution", format: "yesno" }),
    hash: "whenSet",
  }),
  // Free-form, read by nothing: changing it changes the input hash, so a sweep reruns its jobs.
  version: parameter({
    input: Schema.optional(Schema.String),
    column: column(Schema.OptionFromNullOr(Schema.String), { label: "Version", group: "Settings", format: "text" }),
    hash: "whenSet",
  }),
}

// Every input of a job, flat. The rest of the stack derives from this: the request and sweep
// schemas, the Job fields, the insert and select columns, the sort keys, the input hash, the CLI
// label and the HiGHS options the worker sets. Each is a `jobs` column named after its key in
// snake_case. To add one: an entry in one of the groups above and an `ALTER TABLE jobs ADD COLUMN` migration.
export const parameterDefinitions = {
  ...highsParameterDefinitions,
  ...heuristicParameterDefinitions,
  ...workerParameterDefinitions,
}

type Definitions = typeof parameterDefinitions

export type ParameterKey = keyof Definitions

export const parameterKeys = Struct.keys(parameterDefinitions)

export const highsParameterKeys = Struct.keys(highsParameterDefinitions)

const pick = <F extends "input" | "column">(field: F) =>
  Record.fromEntries(Array.map(parameterKeys, (key) => [key, parameterDefinitions[key][field]])) as {
    readonly [K in ParameterKey]: Definitions[K][F]
  }

// The parameters without the kill limit rule: for callers with no kill limit, like the native
// solver, which reads the HiGHS and heuristic ones.
export const ParameterFields = Schema.Struct(pick("input"))

export type ParameterFields = typeof ParameterFields.Encoded

const timeLimitFitsJobLimit = ({ timeLimitSec, jobTimeLimitSec }: typeof ParameterFields.Type) =>
  timeLimitSec === undefined ||
  timeLimitSec < jobTimeLimitSec ||
  `timeLimitSec (${timeLimitSec}s) must be strictly less than jobTimeLimitSec (${jobTimeLimitSec}s)`

// What a job is given. HiGHS keeps its own limit below the kill limit, so it can report its
// incumbent before the worker is killed.
export const Parameters = ParameterFields.check(Schema.makeFilter(timeLimitFitsJobLimit))

export type Parameters = typeof Parameters.Encoded
export type DecodedParameters = typeof Parameters.Type

export const defaultParameters: DecodedParameters = Schema.decodeSync(ParameterFields)({})

// Stored as SQLite values, booleans as bits.
export const ParametersRow = Schema.Struct(pick("column"))
