import { pathToFileURL } from "node:url"
import { Array, Context, Effect, FileSystem, Layer, Path, type PlatformError, Schema } from "effect"

import { InvalidSweepDefinitionError } from "#shared/errors"
import { type DecodedSweepDefinition, SweepDefinition } from "#shared/sweep"

import { SweepFileLoadError, SweepFileNotFoundError } from "../errors.ts"
import { type SweepSourcesError, validateAndOrderSweeps } from "../sweeps/sources.ts"

export type SweepFileError =
  | SweepFileNotFoundError
  | SweepFileLoadError
  | InvalidSweepDefinitionError
  | SweepSourcesError
  | PlatformError.PlatformError

const decodeSweeps = Schema.decodeUnknownEffect(Schema.Array(SweepDefinition))

const resolveSweepPaths = (
  sweep: DecodedSweepDefinition,
  sweepDir: string,
  pathService: Path.Path,
): SweepDefinition => {
  if (sweep.models === "miplib") {
    return sweep
  }
  const models = Array.map(sweep.models, (entry) => {
    if ("miplib" in entry) {
      return entry
    }
    return {
      path: entry.path,
      resolvedPath: pathService.resolve(sweepDir, entry.path),
    }
  })
  return { ...sweep, models }
}

const importSweepModule = (resolvedPath: string) =>
  Effect.tryPromise({
    try: () => import(pathToFileURL(resolvedPath).href) as Promise<{ readonly default?: object }>,
    catch: (cause) => new SweepFileLoadError({ path: resolvedPath, cause: String(cause) }),
  })

const load = Effect.fn("adapters.sweep-file.load")(function* (
  filePath: string,
): Effect.fn.Return<
  ReadonlyArray<SweepDefinition>,
  SweepFileError,
  FileSystem.FileSystem | Path.Path
> {
  const fs = yield* FileSystem.FileSystem
  const pathService = yield* Path.Path
  const resolvedPath = pathService.resolve(filePath)
  if (!(yield* fs.exists(resolvedPath))) {
    return yield* new SweepFileNotFoundError({ path: resolvedPath })
  }
  const loaded = yield* importSweepModule(resolvedPath)
  const sweeps = yield* decodeSweeps(loaded.default).pipe(
    Effect.mapError((error) => new InvalidSweepDefinitionError({ message: error.message })),
  )
  const ordered = yield* validateAndOrderSweeps(sweeps)
  const sweepDir = pathService.dirname(resolvedPath)
  return Array.map(ordered, (sweep) => resolveSweepPaths(sweep, sweepDir, pathService))
})

// Dynamic TypeScript import for user sweep files, isolated in an adapter service.
export class SweepFileLoader extends Context.Service<
  SweepFileLoader,
  {
    readonly load: (
      filePath: string,
    ) => Effect.Effect<
      ReadonlyArray<SweepDefinition>,
      SweepFileError,
      FileSystem.FileSystem | Path.Path
    >
  }
>()("opt/adapters/sweep-file/SweepFileLoader") {
  static readonly layer = Layer.succeed(SweepFileLoader, { load })
}
