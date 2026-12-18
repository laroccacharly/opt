import { ptr, toArrayBuffer } from "bun:ffi"
import { Effect, Match, Option, type Scope } from "effect"

import type { HighsOption } from "#shared/parameters"

import { OBJECTIVE_MISMATCH_TOLERANCE } from "../constants.ts"
import {
  FixColumnsError,
  type HighsModelError,
  ObjectiveMismatchError,
  SolverInfoError,
  SolverOptionError,
  SolverRunError,
  StartSolutionError,
} from "../errors.ts"
import { BRIDGE_CODE, type Highs, type NativeLib, OUT_INTS_LEN, OUT_SCALARS_LEN } from "./abi.ts"
import { expectBridgeOk } from "./bridge-status.ts"
import { type HighsMetrics, decodeRunOutput } from "./run-output.ts"

// One HiGHS instance and the library that owns it: what every binding takes.
export interface HighsHandle {
  readonly lib: NativeLib
  readonly highs: Highs
}

// One run of HiGHS on the loaded model. `colValues` and `reducedCosts` are views of HiGHS's own
// memory, not copies: valid only until the next run or until the instance is freed. None without
// a feasible solution; `reducedCosts` is also none after a MIP solve, which has no duals.
export interface HighsRun {
  readonly metrics: HighsMetrics
  readonly colValues: Option.Option<Float64Array>
  readonly reducedCosts: Option.Option<Float64Array>
}

// C never frees HiGHS, so the scope always does, whether the solve succeeded or not.
export const createHighs = (lib: NativeLib): Effect.Effect<HighsHandle, SolverRunError, Scope.Scope> =>
  Effect.acquireRelease(
    Effect.gen(function* () {
      const highs = lib.symbols.opt_highs_create()
      if (highs === null) {
        return yield* new SolverRunError()
      }
      return { lib, highs }
    }),
    ({ highs }) => Effect.sync(() => lib.symbols.opt_highs_free(highs)),
  )

const callSetter = ({ lib, highs }: HighsHandle, option: HighsOption, value: number | boolean): number =>
  Match.value(option.type).pipe(
    Match.when("bool", () => lib.symbols.opt_highs_set_bool_option(highs, option.option, value === true)),
    Match.when("int", () => lib.symbols.opt_highs_set_int_option(highs, option.option, Number(value))),
    Match.when("double", () => lib.symbols.opt_highs_set_double_option(highs, option.option, Number(value))),
    Match.exhaustive,
  )

export const setOption = Effect.fn("ffi.highs.setOption")(function* (
  handle: HighsHandle,
  option: HighsOption,
  value: number | boolean,
): Effect.fn.Return<void, SolverOptionError> {
  yield* expectBridgeOk(callSetter(handle, option, value), {
    [BRIDGE_CODE.option]: () => new SolverOptionError({ option: option.option, value: String(value) }),
  })
})

type ColumnVectorPointer = ReturnType<NativeLib["symbols"]["opt_highs_col_value"]>

// One of HiGHS's per-column vectors, lent rather than copied.
const borrowColumnVector = ({ lib, highs }: HighsHandle, values: ColumnVectorPointer): Option.Option<Float64Array> => {
  if (values === null) {
    return Option.none()
  }
  const numCol = lib.symbols.opt_highs_num_col(highs)
  if (numCol === 0) {
    return Option.some(new Float64Array(0))
  }
  return Option.some(new Float64Array(toArrayBuffer(values, 0, numCol * Float64Array.BYTES_PER_ELEMENT)))
}

// Guards against solver bugs where the reported objective diverges from the returned primal vector.
const objectiveMatches = (reported: number, computed: number): boolean => {
  if (!Number.isFinite(computed)) {
    return false
  }
  const scale = Math.max(1, Math.abs(reported), Math.abs(computed))
  return Math.abs(computed - reported) <= OBJECTIVE_MISMATCH_TOLERANCE * scale
}

const finiteOrNone = (value: number): Option.Option<number> => {
  if (Number.isFinite(value)) {
    return Option.some(value)
  }
  return Option.none()
}

const verifySolutionObjective = (
  { lib, highs }: HighsHandle,
  reported: Option.Option<number>,
): Effect.Effect<void, ObjectiveMismatchError> => {
  if (Option.isNone(reported)) {
    return Effect.void
  }
  const computed = lib.symbols.opt_highs_solution_objective(highs)
  if (objectiveMatches(reported.value, computed)) {
    return Effect.void
  }
  return Effect.fail(new ObjectiveMismatchError({ reported: reported.value, computed: finiteOrNone(computed) }))
}

export const runHighs = Effect.fn("ffi.highs.runHighs")(function* (
  handle: HighsHandle,
): Effect.fn.Return<HighsRun, SolverRunError | SolverInfoError | HighsModelError | ObjectiveMismatchError> {
  const scalars = new Float64Array(OUT_SCALARS_LEN)
  const ints = new Int32Array(OUT_INTS_LEN)
  yield* expectBridgeOk<SolverRunError | SolverInfoError>(
    handle.lib.symbols.opt_run(handle.highs, ptr(scalars), ptr(ints)),
    {
      [BRIDGE_CODE.run]: () => new SolverRunError(),
      [BRIDGE_CODE.info]: () => new SolverInfoError(),
    },
  )
  const metrics = yield* Effect.fromResult(decodeRunOutput(scalars, ints))
  if (!Option.contains(metrics.hasSolution, true)) {
    return { metrics, colValues: Option.none(), reducedCosts: Option.none() }
  }
  yield* verifySolutionObjective(handle, metrics.objectiveValue)
  const { lib, highs } = handle
  return {
    metrics,
    colValues: borrowColumnVector(handle, lib.symbols.opt_highs_col_value(highs)),
    reducedCosts: borrowColumnVector(handle, lib.symbols.opt_highs_col_dual(highs)),
  }
})

// The HiGHS variable type of each column. The bridge can only reject a null pointer here,
// which expectBridgeOk turns into a defect.
export const readIntegrality = Effect.fn("ffi.highs.readIntegrality")(function* ({
  lib,
  highs,
}: HighsHandle): Effect.fn.Return<Int32Array> {
  const integrality = new Int32Array(lib.symbols.opt_highs_num_col(highs))
  if (integrality.length === 0) {
    return integrality
  }
  yield* expectBridgeOk<never>(lib.symbols.get_integrality(highs, ptr(integrality)), {})
  return integrality
})

// `colValues` holds one value per column of the loaded model.
export const setStartSolution = Effect.fn("ffi.highs.setStartSolution")(function* (
  { lib, highs }: HighsHandle,
  colValues: Float64Array,
): Effect.fn.Return<void, StartSolutionError> {
  if (colValues.length === 0) {
    return
  }
  yield* expectBridgeOk(lib.symbols.set_start_solution(highs, ptr(colValues)), {
    [BRIDGE_CODE.start]: () => new StartSolutionError({ numCol: colValues.length }),
  })
})

// `columns` holds ascending, distinct column indices.
export const fixColumnsToZero = Effect.fn("ffi.highs.fixColumnsToZero")(function* (
  { lib, highs }: HighsHandle,
  columns: Int32Array,
): Effect.fn.Return<void, FixColumnsError> {
  if (columns.length === 0) {
    return
  }
  yield* expectBridgeOk(lib.symbols.fix_cols_to_zero(highs, columns.length, ptr(columns)), {
    [BRIDGE_CODE.fix]: () => new FixColumnsError({ count: columns.length }),
  })
})
