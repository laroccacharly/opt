import { Duration, Effect, type PlatformError, Schema, type Scope, Stream, String } from "effect"
import { ChildProcess, ChildProcessSpawner } from "effect/process"

import { WORKER_FORCE_KILL_AFTER } from "../constants.ts"
import {
  WorkerExitError,
  WorkerOutputDecodeError,
  WorkerTimeoutError,
  type WorkerError,
} from "../errors.ts"
import { Paths } from "../paths.ts"
import type { WorkerMetrics } from "#shared/metrics"
import { MetricsJson, type WorkerRequest, WorkerRequestJson } from "../schema.ts"

// The program a worker runs; it reads a job request on stdin and prints metrics.
export interface WorkerCommand {
  readonly command: string
  readonly args: ReadonlyArray<string>
}

export const defaultWorkerCommand: Effect.Effect<WorkerCommand, never, Paths> = Paths.useSync((paths) => ({
  command: process.execPath,
  args: [paths.workerEntryPath],
}))

const textEncoder = new TextEncoder()
const encodeInput = Schema.encodeSync(WorkerRequestJson)
const decodeOutput = Schema.decodeUnknownEffect(MetricsJson)

const readText = <E>(stream: Stream.Stream<Uint8Array, E>) => stream.pipe(Stream.decodeText(), Stream.mkString)

const makeWorkerProcess = (worker: WorkerCommand, request: WorkerRequest) =>
  ChildProcess.make(worker.command, [...worker.args], {
    stdin: Stream.make(textEncoder.encode(encodeInput(request))),
    stdout: "pipe",
    stderr: "pipe",
    forceKillAfter: WORKER_FORCE_KILL_AFTER,
  })

export const spawnWorker = Effect.fn("worker.process.spawnWorker")(
  function* (
    worker: WorkerCommand,
    request: WorkerRequest,
  ): Effect.fn.Return<
    WorkerMetrics,
    WorkerError | PlatformError.PlatformError,
    ChildProcessSpawner.ChildProcessSpawner | Scope.Scope
  > {
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
    const handle = yield* spawner.spawn(makeWorkerProcess(worker, request))
    const [stdout, stderr, code] = yield* Effect.all(
      [readText(handle.stdout), readText(handle.stderr), handle.exitCode],
      { concurrency: "unbounded" },
    )
    if (code !== 0) {
      return yield* new WorkerExitError({ code, stderr: String.trim(stderr) })
    }
    return yield* decodeOutput(stdout).pipe(
      Effect.mapError(
        (error) => new WorkerOutputDecodeError({ stdout: String.trim(stdout), cause: error.message }),
      ),
    )
  },
  (spawn, _worker, request) =>
    spawn.pipe(
      Effect.scoped,
      Effect.timeoutOrElse({
        duration: Duration.seconds(request.parameters.jobTimeLimitSec),
        orElse: () => Effect.fail(new WorkerTimeoutError({ limitSec: request.parameters.jobTimeLimitSec })),
      }),
    ),
)
