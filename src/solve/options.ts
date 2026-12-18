import { Array, Effect } from "effect"

import {
  type DecodedParameters,
  type HighsOption,
  highsParameterDefinitions,
  highsParameterKeys,
} from "#shared/parameters"

import type { SolverOptionError } from "../errors.ts"
import { setOption } from "../ffi/highs.ts"
import type { SolveContext } from "./solve-context.ts"

interface HighsSetting {
  readonly option: HighsOption
  readonly value: number | boolean
}

// The solve clock must not count the model read, so its options wait until after the load.
export type OptionPhase = "beforeLoad" | "afterLoad"

const phaseOf = (option: HighsOption): OptionPhase => {
  if (option.afterLoad === true) {
    return "afterLoad"
  }
  return "beforeLoad"
}

// The set HiGHS parameters of one phase; unset ones keep HiGHS's defaults.
const highsSettings = (parameters: DecodedParameters, phase: OptionPhase): ReadonlyArray<HighsSetting> =>
  Array.flatMap(highsParameterKeys, (key) => {
    const option = highsParameterDefinitions[key].highs
    const value = parameters[key]
    if (value === undefined || phaseOf(option) !== phase) {
      return []
    }
    return [{ option, value }]
  })

export const applyHighsOptions = (context: SolveContext, phase: OptionPhase): Effect.Effect<void, SolverOptionError> =>
  Effect.forEach(
    highsSettings(context.parameters, phase),
    ({ option, value }) => setOption(context.handle, option, value),
    { concurrency: 1, discard: true },
  )
