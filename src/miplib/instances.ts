import { Array, Effect, FileSystem, type PlatformError } from "effect"

import { MiplibInstanceNotFoundError, MiplibNotSetupError } from "../errors.ts"
import { Paths } from "../paths.ts"

const MPS_FILE_PATTERN = /^(.+)\.mps(\.gz)?$/

const extractInstanceNames = (entries: ReadonlyArray<string>): ReadonlyArray<string> => {
  const names = Array.flatMap(entries, (entry) => {
    const match = MPS_FILE_PATTERN.exec(entry)
    if (match?.[1] === undefined) {
      return []
    }
    return [match[1]]
  })
  return [...new Set(names)].sort()
}

export const readInstanceNames = Effect.fn("miplib.instances.readInstanceNames")(function* (
  instancesDir?: string,
): Effect.fn.Return<ReadonlyArray<string>, PlatformError.PlatformError, FileSystem.FileSystem | Paths> {
  const fs = yield* FileSystem.FileSystem
  const paths = yield* Paths
  const dir = instancesDir ?? paths.miplibInstancesDir
  const exists = yield* fs.exists(dir)
  if (!exists) {
    return []
  }
  const entries = yield* fs.readDirectory(dir)
  return extractInstanceNames(entries)
})

export const listMiplibInstances: Effect.Effect<
  ReadonlyArray<string>,
  MiplibNotSetupError | PlatformError.PlatformError,
  FileSystem.FileSystem | Paths
> = Effect.gen(function* () {
  const paths = yield* Paths
  const names = yield* readInstanceNames()
  if (names.length === 0) {
    return yield* new MiplibNotSetupError({ dir: paths.miplibDataDir })
  }
  return names
})

export const resolveMiplibInstancePath = Effect.fn("miplib.instances.resolveMiplibInstancePath")(function* (
  name: string,
): Effect.fn.Return<
  string,
  MiplibNotSetupError | MiplibInstanceNotFoundError | PlatformError.PlatformError,
  FileSystem.FileSystem | Paths
> {
  const fs = yield* FileSystem.FileSystem
  const paths = yield* Paths
  if (!(yield* fs.exists(paths.miplibInstancesDir))) {
    return yield* new MiplibNotSetupError({ dir: paths.miplibDataDir })
  }

  for (const ext of [".mps.gz", ".mps"]) {
    const candidate = paths.join(paths.miplibInstancesDir, `${name}${ext}`)
    if (yield* fs.exists(candidate)) {
      return candidate
    }
  }

  return yield* new MiplibInstanceNotFoundError({
    instance: name,
    instancesDir: paths.miplibInstancesDir,
  })
})
