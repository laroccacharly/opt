import { type Pointer, type dlopen, FFIType } from "bun:ffi"

import type { HighsErrorStatus } from "../errors.ts"
import type { SolveStatus } from "#shared/metrics"

// Single TypeScript mirror of native/opt_bridge.h and HiGHS kHighsModelStatus*.
export const OUT_SCALARS_LEN = 7
export const OUT_INTS_LEN = 5

export const SCALAR_INDEX = {
  objective: 0,
  dualBound: 1,
  lpLowerBound: 2,
  runtime: 3,
  lpTime: 4,
  mipGap: 5,
  mipNodeCount: 6,
} as const

export const INT_INDEX = {
  modelStatus: 0,
  primalStatus: 1,
  numZero: 2,
  numFixed: 3,
  objectiveSense: 4,
} as const

// HiGHS's kHighsObjSense* values.
export const OBJECTIVE_SENSE = {
  1: "minimize",
  [-1]: "maximize",
} as const

export const SOLUTION_STATUS = {
  none: 0,
  infeasible: 1,
  feasible: 2,
} as const

export const BRIDGE_CODE = {
  ok: 0,
  invalidArg: 1,
  option: 2,
  load: 3,
  pass: 4,
  run: 5,
  info: 6,
  fix: 7,
  start: 8,
} as const

type ModelStatusEntry =
  | { readonly kind: "error"; readonly status: HighsErrorStatus }
  | { readonly kind: "ok"; readonly status: SolveStatus }

export const MODEL_STATUS: Readonly<Record<number, ModelStatusEntry>> = {
  1: { kind: "error", status: "load_error" },
  2: { kind: "error", status: "model_error" },
  3: { kind: "error", status: "presolve_error" },
  4: { kind: "error", status: "solve_error" },
  5: { kind: "error", status: "postsolve_error" },
  6: { kind: "ok", status: "empty" },
  7: { kind: "ok", status: "optimal" },
  8: { kind: "ok", status: "infeasible" },
  9: { kind: "ok", status: "unbounded_or_infeasible" },
  10: { kind: "ok", status: "unbounded" },
  13: { kind: "ok", status: "time_limit" },
  14: { kind: "ok", status: "iteration_limit" },
  16: { kind: "ok", status: "solution_limit" },
}

export const FFI_SYMBOLS = {
  opt_highs_version: {
    args: [],
    returns: FFIType.cstring,
  },
  opt_highs_create: {
    args: [],
    returns: FFIType.ptr,
  },
  opt_highs_set_bool_option: {
    args: [FFIType.ptr, FFIType.cstring, FFIType.bool],
    returns: FFIType.i32,
  },
  opt_highs_set_int_option: {
    args: [FFIType.ptr, FFIType.cstring, FFIType.i32],
    returns: FFIType.i32,
  },
  opt_highs_set_double_option: {
    args: [FFIType.ptr, FFIType.cstring, FFIType.f64],
    returns: FFIType.i32,
  },
  opt_read_model: {
    args: [FFIType.ptr, FFIType.cstring],
    returns: FFIType.i32,
  },
  opt_pass_csc: {
    args: [
      FFIType.ptr,
      FFIType.i32,
      FFIType.i32,
      FFIType.i32,
      FFIType.bool,
      FFIType.f64,
      FFIType.ptr,
      FFIType.ptr,
      FFIType.ptr,
      FFIType.ptr,
      FFIType.ptr,
      FFIType.ptr,
      FFIType.ptr,
      FFIType.ptr,
      FFIType.ptr,
    ],
    returns: FFIType.i32,
  },
  opt_run: {
    args: [FFIType.ptr, FFIType.ptr, FFIType.ptr],
    returns: FFIType.i32,
  },
  opt_highs_num_col: {
    args: [FFIType.ptr],
    returns: FFIType.i32,
  },
  opt_highs_col_value: {
    args: [FFIType.ptr],
    returns: FFIType.ptr,
  },
  opt_highs_col_dual: {
    args: [FFIType.ptr],
    returns: FFIType.ptr,
  },
  opt_highs_solution_objective: {
    args: [FFIType.ptr],
    returns: FFIType.f64,
  },
  get_integrality: {
    args: [FFIType.ptr, FFIType.ptr],
    returns: FFIType.i32,
  },
  fix_cols_to_zero: {
    args: [FFIType.ptr, FFIType.i32, FFIType.ptr],
    returns: FFIType.i32,
  },
  set_start_solution: {
    args: [FFIType.ptr, FFIType.ptr],
    returns: FFIType.i32,
  },
  opt_highs_free: {
    args: [FFIType.ptr],
    returns: FFIType.void,
  },
} as const

export type NativeLib = ReturnType<typeof dlopen<typeof FFI_SYMBOLS>>

// A HiGHS instance; bun:ffi may hand a pointer back as a bigint.
export type Highs = Pointer | bigint
