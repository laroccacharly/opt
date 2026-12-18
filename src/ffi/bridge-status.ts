import { Effect } from "effect"

import { NativeArgumentsRejectedError, UnexpectedBridgeCodeError } from "../errors.ts"
import { BRIDGE_CODE } from "./abi.ts"

// The error for each code a bridge call can fail with. Any other code is a defect: invalid
// arguments mean the schemas missed something.
export const expectBridgeOk = <E>(
  rc: number,
  failures: Readonly<Record<number, () => E>>,
): Effect.Effect<void, E> => {
  if (rc === BRIDGE_CODE.ok) {
    return Effect.void
  }
  if (rc === BRIDGE_CODE.invalidArg) {
    return Effect.die(new NativeArgumentsRejectedError())
  }
  const failure = failures[rc]
  if (failure === undefined) {
    return Effect.die(new UnexpectedBridgeCodeError({ code: rc }))
  }
  return Effect.fail(failure())
}
