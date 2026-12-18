import { Effect, Number, Record, Schema } from "effect"

import { DATA_SOURCES } from "#shared/constants"
import { Job, JobRequest } from "#shared/job"
import { SolveStatus, WorkerMetrics } from "#shared/metrics"
import { ModelPath } from "#shared/model"
import { ParameterFields } from "#shared/parameters"

const MAX_INT32 = 0x7fffffff

export const VAR_TYPE = {
  continuous: 0,
  integer: 1,
  semiContinuous: 2,
  semiInteger: 3,
  implicitInteger: 4,
} as const

const MAX_VAR_TYPE = VAR_TYPE.implicitInteger

const NonNegativeInt32 = Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: MAX_INT32 }))

const validColumnStarts = (aStart: Int32Array, numCol: number, numNz: number): boolean => {
  const hasTrailingEnd = aStart.length === numCol + 1 && aStart[numCol] === numNz
  if (aStart.length !== numCol && !hasTrailingEnd) {
    return false
  }
  if (numCol > 0 && aStart[0] !== 0) {
    return false
  }
  let prev = 0
  for (let col = 0; col < numCol; col++) {
    const start = aStart[col] ?? -1
    if (!Number.between(start, { minimum: prev, maximum: numNz })) {
      return false
    }
    prev = start
  }
  return true
}

const Float64ArraySchema = Schema.instanceOf(Float64Array, { expected: "Float64Array" })
const Int32ArraySchema = Schema.instanceOf(Int32Array, { expected: "Int32Array" })

const FiniteFloat64Array = Float64ArraySchema.check(
  Schema.makeFilter(
    (values) => values.every(globalThis.Number.isFinite) || "Expected all values to be finite numbers",
  ),
)

const LowerBoundsFloat64Array = Float64ArraySchema.check(
  Schema.makeFilter(
    (values) =>
      values.every((value) => value < Infinity) || "Expected lower bounds without NaN or +Infinity",
  ),
)

const UpperBoundsFloat64Array = Float64ArraySchema.check(
  Schema.makeFilter(
    (values) =>
      values.every((value) => value > -Infinity) || "Expected upper bounds without NaN or -Infinity",
  ),
)

const VarTypeInt32Array = Int32ArraySchema.check(
  Schema.makeFilter(
    (values) =>
      values.every((value) => Number.between(value, { minimum: 0, maximum: MAX_VAR_TYPE })) ||
      `Expected variable types in [0, ${MAX_VAR_TYPE}]`,
  ),
)

export { SolveStatus }

export const MpsSolveInput = Schema.Struct({
  path: ModelPath,
  parameters: ParameterFields.pipe(Schema.withDecodingDefault(Effect.succeed({}))),
})

const SolveSense = Schema.Literals(["minimize", "maximize"])

export const CscModel = Schema.Struct({
  numCol: NonNegativeInt32,
  numRow: NonNegativeInt32,
  sense: SolveSense.pipe(Schema.withDecodingDefault(Effect.succeed("minimize"))),
  offset: Schema.Finite.pipe(Schema.withDecodingDefault(Effect.succeed(0))),
  colCost: FiniteFloat64Array,
  colLower: LowerBoundsFloat64Array,
  colUpper: UpperBoundsFloat64Array,
  rowLower: LowerBoundsFloat64Array,
  rowUpper: UpperBoundsFloat64Array,
  aStart: Int32ArraySchema,
  aIndex: Int32ArraySchema,
  aValue: FiniteFloat64Array,
  integrality: Schema.optional(VarTypeInt32Array),
}).check(
  Schema.makeFilter((model) => {
    const numNz = model.aIndex.length
    if ((model.numCol === 0 || model.numRow === 0) && numNz > 0) {
      return "CSC model cannot have nonzeros when numCol or numRow is 0"
    }
    if (
      model.colCost.length !== model.numCol ||
      model.colLower.length !== model.numCol ||
      model.colUpper.length !== model.numCol
    ) {
      return `Column arrays must have length ${model.numCol}`
    }
    if (model.rowLower.length !== model.numRow || model.rowUpper.length !== model.numRow) {
      return `Row bound arrays must have length ${model.numRow}`
    }
    if (model.aValue.length !== numNz) {
      return `aValue must have the same length as aIndex (${numNz})`
    }
    if (model.integrality !== undefined && model.integrality.length !== model.numCol) {
      return `integrality must have length ${model.numCol}`
    }
    if (!validColumnStarts(model.aStart, model.numCol, numNz)) {
      return `aStart must be non-decreasing within [0, ${numNz}] with length ${model.numCol} (or ${model.numCol + 1})`
    }
    if (!model.aIndex.every((row) => row >= 0 && row < model.numRow)) {
      return `aIndex entries must be within [0, ${model.numRow})`
    }
    return true
  }),
)

export type CscModel = typeof CscModel.Encoded
export type DecodedCscModel = typeof CscModel.Type

export const CscSolveInput = Schema.Struct({
  model: CscModel,
  parameters: ParameterFields.pipe(Schema.withDecodingDefault(Effect.succeed({}))),
})

// A source job resolved by the pool when the job starts, so the worker never opens the database.
export const SourceJob = Schema.Struct({
  row: Job,
  solutionPath: ModelPath,
})

export type SourceJob = typeof SourceJob.Type

// The source jobs of a job's `sourceRefs` that still have a row, by data source name.
export const JobSources = Schema.Struct(Record.map(DATA_SOURCES, () => Schema.optionalKey(SourceJob)))

export type JobSources = typeof JobSources.Type

// What a worker reads on stdin: the job request and its resolved source jobs.
export const WorkerRequest = Schema.Struct({
  ...JobRequest.fields,
  sources: JobSources,
})

export type WorkerRequest = typeof WorkerRequest.Type

export const WorkerRequestJson = WorkerRequest.pipe(Schema.toCodecJson, Schema.fromJsonString)
// What a worker prints: the job's metrics.
export const MetricsJson = WorkerMetrics.pipe(Schema.toCodecJson, Schema.fromJsonString)
