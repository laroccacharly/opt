import { BunHttpServer } from "@effect/platform-bun"
import { Effect, Layer } from "effect"
import { Digest, SecureRandom } from "effect/crypto"
import { HttpRouter } from "effect/http"
import { HttpApiBuilder } from "effect/http-api"

import { OptApi } from "#shared/api"
import { SERVER_HOST } from "#shared/constants"
import { BunBuild } from "../adapters/bun-build.ts"
import { cancelOrphanedJobs, makeDbLayer } from "../db/index.ts"
import { NativeSolver } from "../solve/index.ts"
import { WorkerPool } from "../worker/index.ts"
import { chartsHandlers, jobsHandlers, metricsHandlers, sweepsHandlers } from "./handlers.ts"
import { staticFilesRoutes } from "./static-files.ts"
import { buildUi } from "./ui-bundle.ts"
import { nowIso } from "../time.ts"

export interface ServerOptions {
  // 0 lets the OS pick, for tests.
  readonly port: number
  readonly dbPath: string
  readonly maxCores: number
}

const startup = Effect.gen(function* () {
  yield* buildUi
  const now = yield* nowIso
  yield* cancelOrphanedJobs(now)
})

const routes = Layer.mergeAll(
  HttpApiBuilder.layer(OptApi).pipe(
    Layer.provide(Layer.mergeAll(jobsHandlers, chartsHandlers, metricsHandlers, sweepsHandlers)),
  ),
  staticFilesRoutes,
)

// The pool starts after startup has cancelled the jobs a previous server left behind.
export const serverLayer = (options: ServerOptions) =>
  HttpRouter.serve(routes, { disableLogger: true }).pipe(
    Layer.provideMerge(BunHttpServer.layer({ hostname: SERVER_HOST, port: options.port })),
    Layer.provideMerge(
      Layer.mergeAll(
        WorkerPool.layer({ maxCores: options.maxCores }),
        NativeSolver.Default,
        Digest.layerWebCrypto,
      ),
    ),
    Layer.provideMerge(Layer.effectDiscard(startup)),
    Layer.provideMerge(Layer.mergeAll(makeDbLayer(options.dbPath), BunBuild.layer, SecureRandom.layerWebCrypto)),
  )

export const runServer = (options: ServerOptions) => Layer.launch(serverLayer(options))
