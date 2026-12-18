import { BunRuntime, BunStdio } from "@effect/platform-bun"
import { Console, Effect, Match, Schema, Stdio, Stream } from "effect"

// Stands in for the solver worker; the request's path names how it misbehaves.
const decodeRequest = Schema.decodeUnknownEffect(Schema.fromJsonString(Schema.Struct({ path: Schema.String })))

const misbehave = (path: string) =>
  Match.value(path).pipe(
    Match.when("crash-exit", () =>
      Console.error("simulated worker crash").pipe(Effect.andThen(Effect.sync(() => process.exit(1)))),
    ),
    Match.when("crash-signal", () => Effect.sync(() => process.kill(process.pid, "SIGKILL"))),
    Match.when("hang", () => Effect.never),
    Match.orElse(() => Effect.void),
  )

const program = Effect.gen(function* () {
  const stdio = yield* Stdio.Stdio
  const input = yield* stdio.stdin.pipe(Stream.decodeText(), Stream.mkString)
  const { path } = yield* decodeRequest(input)
  yield* misbehave(path)
})

program.pipe(Effect.provide(BunStdio.layer), BunRuntime.runMain)
