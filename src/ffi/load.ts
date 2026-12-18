import { ptr } from "bun:ffi"
import { Duration, Effect, Option } from "effect"

import { ModelLoadError, ModelPassError } from "../errors.ts"
import type { DecodedCscModel } from "../schema.ts"
import { BRIDGE_CODE } from "./abi.ts"
import { expectBridgeOk } from "./bridge-status.ts"
import type { HighsHandle } from "./highs.ts"

// The call is synchronous, so the clock measures HiGHS's work. Callers prepare its arguments
// beforehand so that preparing them stays out of the measurement. Succeeds with the seconds.
const timedLoad = <E>(
  call: () => number,
  failures: Readonly<Record<number, () => E>>,
): Effect.Effect<number, E> =>
  Effect.sync(call).pipe(
    Effect.timed,
    Effect.flatMap(([duration, rc]) =>
      expectBridgeOk(rc, failures).pipe(Effect.as(Duration.toSeconds(duration))),
    ),
  )

export const readModelFile = ({ lib, highs }: HighsHandle, path: string): Effect.Effect<number, ModelLoadError> =>
  timedLoad(() => lib.symbols.opt_read_model(highs, path), {
    [BRIDGE_CODE.load]: () => new ModelLoadError({ path }),
  })

const pointerOrNull = (array?: Float64Array | Int32Array) =>
  Option.fromUndefinedOr(array).pipe(
    Option.filter((values) => values.length > 0),
    Option.map(ptr),
    Option.getOrNull,
  )

const cscArguments = (model: DecodedCscModel) =>
  [
    model.numCol,
    model.numRow,
    model.aIndex.length,
    model.sense === "maximize",
    model.offset,
    pointerOrNull(model.colCost),
    pointerOrNull(model.colLower),
    pointerOrNull(model.colUpper),
    pointerOrNull(model.rowLower),
    pointerOrNull(model.rowUpper),
    pointerOrNull(model.aStart),
    pointerOrNull(model.aIndex),
    pointerOrNull(model.aValue),
    pointerOrNull(model.integrality),
  ] as const

export const passCscModel = ({ lib, highs }: HighsHandle, model: DecodedCscModel): Effect.Effect<number, ModelPassError> => {
  const args = cscArguments(model)
  return timedLoad(() => lib.symbols.opt_pass_csc(highs, ...args), {
    [BRIDGE_CODE.pass]: () => new ModelPassError(),
  })
}
