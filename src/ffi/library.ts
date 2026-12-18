import { dlopen } from "bun:ffi"
import { Effect, FileSystem, type Scope } from "effect"

import { NativeLibraryLoadError, NativeLibraryNotCompiledError, NullHighsVersionError } from "../errors.ts"
import { FFI_SYMBOLS, type NativeLib } from "./abi.ts"

// The scope closes the library, after every HiGHS instance made from it is freed.
export const openNativeLib = (
  libPath: string,
): Effect.Effect<
  NativeLib,
  NativeLibraryNotCompiledError | NativeLibraryLoadError,
  FileSystem.FileSystem | Scope.Scope
> =>
  Effect.acquireRelease(
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const exists = yield* fs.exists(libPath).pipe(Effect.orElseSucceed(() => false))
      if (!exists) {
        return yield* new NativeLibraryNotCompiledError({ path: libPath })
      }
      return yield* Effect.try({
        try: () => dlopen(libPath, FFI_SYMBOLS),
        catch: (cause) => new NativeLibraryLoadError({ path: libPath, cause: String(cause) }),
      })
    }),
    (lib) => Effect.sync(() => lib.close()),
  )

export const readHighsVersion = Effect.fn("ffi.library.readHighsVersion")(function* (
  lib: NativeLib,
): Effect.fn.Return<string> {
  const version = lib.symbols.opt_highs_version()
  if (version === null) {
    return yield* Effect.die(new NullHighsVersionError())
  }
  return version.toString()
})
