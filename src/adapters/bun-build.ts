import { Array, Context, Effect, Layer, pipe } from "effect"

import { UiBuildError } from "../errors.ts"

const formatLogs = (logs: ReadonlyArray<BuildMessage | ResolveMessage>) =>
  pipe(
    logs,
    Array.map((log) => log.message),
    Array.join("\n"),
  )

const build = (config: Bun.BuildConfig) =>
  Effect.tryPromise({
    try: () => Bun.build({ ...config, throw: false }),
    catch: (cause) => new UiBuildError({ entry: Array.join(config.entrypoints, ", "), logs: String(cause) }),
  }).pipe(
    Effect.flatMap((output) => {
      if (output.success) {
        return Effect.void
      }
      return Effect.fail(
        new UiBuildError({ entry: Array.join(config.entrypoints, ", "), logs: formatLogs(output.logs) }),
      )
    }),
  )

// Bun's bundler, the one Promise API the server needs.
export class BunBuild extends Context.Service<
  BunBuild,
  { readonly build: (config: Bun.BuildConfig) => Effect.Effect<void, UiBuildError> }
>()("opt/adapters/bun-build/BunBuild") {
  static readonly layer = Layer.succeed(BunBuild, { build })
}
