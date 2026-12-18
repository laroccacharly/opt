import { BunFileSystem, BunPath, BunRuntime, BunStdio } from "@effect/platform-bun"
import { Cause, Effect, Layer, type PlatformError, Schema, type Sink, Stdio, Stream } from "effect"

import { Paths } from "../paths.ts"
import { NativeSolver } from "../solve/index.ts"
import { MetricsJson, WorkerRequestJson } from "../schema.ts"
import { solveJob } from "./solve-job.ts"

const decodeInput = Schema.decodeUnknownEffect(WorkerRequestJson)
const encodeOutput = Schema.encodeEffect(MetricsJson)

const baseServices = Layer.mergeAll(BunFileSystem.layer, BunPath.layer, BunStdio.layer)
const pathsLayer = Paths.layer.pipe(Layer.provide(BunPath.layer))

const services = NativeSolver.Default.pipe(
  Layer.provideMerge(Layer.mergeAll(baseServices, pathsLayer)),
)

type OutputSink = Sink.Sink<void, string | Uint8Array, never, PlatformError.PlatformError>

const writeTo = (sink: OutputSink, text: string) => Stream.make(text).pipe(Stream.run(sink))

const program = Effect.gen(function* () {
  const stdio = yield* Stdio.Stdio
  const rawInput = yield* stdio.stdin.pipe(Stream.decodeText(), Stream.mkString)
  const request = yield* decodeInput(rawInput)
  const metrics = yield* solveJob(request).pipe(Effect.scoped)
  const output = yield* encodeOutput(metrics)
  yield* writeTo(stdio.stdout(), output)
})

const reportFailure = <E>(cause: Cause.Cause<E>) =>
  Stdio.Stdio.use((stdio) => writeTo(stdio.stderr(), `${Cause.pretty(cause)}\n`))

program.pipe(
  Effect.tapCause(reportFailure),
  Effect.provide(services),
  BunRuntime.runMain({ disableErrorReporting: true }),
)
