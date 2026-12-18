import { Context, Effect, type FileSystem, Layer, Schema, type Scope } from "effect"

import { InvalidSolveArgumentError } from "#shared/errors"
import type { ParameterFields } from "#shared/parameters"

import type { NativeLoadError, NativeSolveError } from "../errors.ts"
import { openNativeLib, readHighsVersion } from "../ffi/library.ts"
import { Paths } from "../paths.ts"
import { type CscModel, CscSolveInput, MpsSolveInput } from "../schema.ts"
import { type Solution, runSolve } from "./run-solve.ts"
import type { SolveSources } from "./solve-context.ts"

const decodeMpsInput = Schema.decodeUnknownEffect(MpsSolveInput)
const decodeCscInput = Schema.decodeUnknownEffect(CscSolveInput)

const toInvalidArgument = (error: { readonly message: string }) =>
  new InvalidSolveArgumentError({ message: error.message })

// Both solves hold HiGHS until the caller's scope closes, so `colValues` can be read in place.
export class NativeSolver extends Context.Service<
  NativeSolver,
  {
    readonly highsVersion: string
    readonly solveMps: (
      path: string,
      parameters?: ParameterFields,
      sources?: SolveSources,
    ) => Effect.Effect<Solution, NativeSolveError, Scope.Scope>
    readonly solveCsc: (
      model: CscModel,
      parameters?: ParameterFields,
      sources?: SolveSources,
    ) => Effect.Effect<Solution, NativeSolveError, Scope.Scope>
  }
>()("opt/solve/solver/NativeSolver") {
  static readonly layer = (
    libPath?: string,
  ): Layer.Layer<NativeSolver, NativeLoadError, FileSystem.FileSystem | Paths> =>
    Layer.effect(
      NativeSolver,
      Effect.gen(function* () {
        const paths = yield* Paths
        const lib = yield* openNativeLib(libPath ?? paths.nativeLibPath)
        const highsVersion = yield* readHighsVersion(lib)

        return NativeSolver.of({
          highsVersion,
          solveMps: Effect.fn("NativeSolver.solveMps")(function* (path, parameters, sources) {
            const valid = yield* decodeMpsInput({ path, parameters }).pipe(Effect.mapError(toInvalidArgument))
            return yield* runSolve(lib, valid.parameters, { kind: "mps", path: valid.path }, sources ?? {})
          }),
          solveCsc: Effect.fn("NativeSolver.solveCsc")(function* (model, parameters, sources) {
            const valid = yield* decodeCscInput({ model, parameters }).pipe(Effect.mapError(toInvalidArgument))
            return yield* runSolve(lib, valid.parameters, { kind: "csc", matrix: valid.model }, sources ?? {})
          }),
        })
      }),
    )

  static readonly Default = NativeSolver.layer()
}

export const highsVersion: Effect.Effect<string, never, NativeSolver> = NativeSolver.useSync(
  (solver) => solver.highsVersion,
)

export const solveMps = (
  path: string,
  parameters?: ParameterFields,
  sources: SolveSources = {},
): Effect.Effect<Solution, NativeSolveError, NativeSolver | Scope.Scope> =>
  NativeSolver.use((solver) => solver.solveMps(path, parameters, sources))

export const solveCsc = (
  model: CscModel,
  parameters?: ParameterFields,
  sources: SolveSources = {},
): Effect.Effect<Solution, NativeSolveError, NativeSolver | Scope.Scope> =>
  NativeSolver.use((solver) => solver.solveCsc(model, parameters, sources))
