import { Clock, Console, Effect, FileSystem } from "effect"

import { BunBuild } from "../adapters/bun-build.ts"
import { Paths } from "../paths.ts"

// Built on every start, so restarting the service ships the current UI.
export const buildUi = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem
  const bunBuild = yield* BunBuild
  const paths = yield* Paths
  const startedAt = yield* Clock.currentTimeMillis
  // Bundles have hashed names, so old ones would pile up.
  yield* fs.remove(paths.uiDistDir, { recursive: true, force: true })
  yield* bunBuild.build({
    entrypoints: [paths.uiEntryPath],
    outdir: paths.uiDistDir,
    // Picks Effect UI's production modules, without its dev checks and hot reload.
    conditions: ["production"],
    define: { "process.env.NODE_ENV": '"production"' },
    minify: true,
    // Absolute, so the page works from any path it is served at.
    publicPath: "/",
  })
  const elapsedMs = (yield* Clock.currentTimeMillis) - startedAt
  yield* Console.log(`Built the UI into ${paths.uiDistDir} in ${elapsedMs}ms`)
})
