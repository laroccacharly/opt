import { Duration, Effect, FileSystem, type PlatformError, Schedule, type Scope, Stream, String } from "effect"
import { HttpClient, type HttpClientError, HttpClientResponse } from "effect/http"
import { ChildProcess, ChildProcessSpawner } from "effect/process"

import {
  MIPLIB_BENCHMARK_INSTANCE_COUNT,
  MIPLIB_BENCHMARK_URL,
  MIPLIB_DOWNLOAD_TIMEOUT,
  MIPLIB_EXTRACT_TIMEOUT,
  MIPLIB_FORCE_KILL_AFTER,
  MIPLIB_RETRY_BASE_DELAY,
  MIPLIB_RETRY_TIMES,
  MIPLIB_SOLUTIONS_URL,
} from "../constants.ts"
import {
  MiplibDownloadTimeoutError,
  MiplibEmptyArchiveError,
  MiplibExtractError,
  MiplibExtractTimeoutError,
  type MiplibSetupError,
} from "../errors.ts"
import { Paths } from "../paths.ts"
import { readInstanceNames } from "./instances.ts"

const RETRY_SCHEDULE = Schedule.exponential(MIPLIB_RETRY_BASE_DELAY).pipe(Schedule.jittered)

export interface MiplibStatus {
  readonly instanceCount: number
  readonly hasSolutions: boolean
  readonly ready: boolean
}

export interface MiplibSetupResult {
  readonly instanceCount: number
  readonly downloadedInstances: boolean
  readonly downloadedSolutions: boolean
  readonly skipped: boolean
}

type DownloadError =
  | HttpClientError.HttpClientError
  | PlatformError.PlatformError
  | MiplibDownloadTimeoutError

const readText = <E>(stream: Stream.Stream<Uint8Array, E>) => stream.pipe(Stream.decodeText(), Stream.mkString)

const isTransientDownloadError = (error: DownloadError): boolean => {
  if (error._tag === "MiplibDownloadTimeoutError") {
    return true
  }
  if (error._tag !== "HttpClientError") {
    return false
  }
  if (error.reason._tag === "TransportError") {
    return true
  }
  if (error.reason._tag === "StatusCodeError") {
    const status = error.reason.response.status
    return status === 429 || status >= 500
  }
  return false
}

const downloadFile = Effect.fn("miplib.setup.downloadFile")(
  function* (
    url: string,
    destPath: string,
  ): Effect.fn.Return<void, DownloadError, HttpClient.HttpClient | FileSystem.FileSystem> {
    const client = yield* HttpClient.HttpClient
    const fs = yield* FileSystem.FileSystem
    const response = yield* client.get(url).pipe(Effect.flatMap(HttpClientResponse.filterStatusOk))
    yield* Stream.run(response.stream, fs.sink(destPath))
  },
  (download, url) =>
    download.pipe(
      Effect.timeoutOrElse({
        duration: MIPLIB_DOWNLOAD_TIMEOUT,
        orElse: () =>
          Effect.fail(
            new MiplibDownloadTimeoutError({
              url,
              timeout: Duration.format(MIPLIB_DOWNLOAD_TIMEOUT),
            }),
          ),
      }),
      Effect.retry({
        schedule: RETRY_SCHEDULE,
        times: MIPLIB_RETRY_TIMES,
        while: isTransientDownloadError,
      }),
    ),
)

const extractArchive = Effect.fn("miplib.setup.extractArchive")(
  function* (
    archivePath: string,
    destinationDir: string,
  ): Effect.fn.Return<
    void,
    MiplibExtractError | MiplibExtractTimeoutError | PlatformError.PlatformError,
    ChildProcessSpawner.ChildProcessSpawner | Scope.Scope
  > {
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
    const cmd = ChildProcess.make("unzip", ["-q", "-o", archivePath, "-d", destinationDir], {
      stdin: "ignore",
      stdout: "ignore",
      stderr: "pipe",
      forceKillAfter: MIPLIB_FORCE_KILL_AFTER,
    })
    const handle = yield* spawner.spawn(cmd)
    const [stderr, code] = yield* Effect.all([readText(handle.stderr), handle.exitCode], {
      concurrency: "unbounded",
    })
    if (code !== 0) {
      return yield* new MiplibExtractError({
        archivePath,
        code,
        stderr: String.trim(stderr),
      })
    }
  },
  (extract, archivePath) =>
    extract.pipe(
      Effect.scoped,
      Effect.timeoutOrElse({
        duration: MIPLIB_EXTRACT_TIMEOUT,
        orElse: () =>
          Effect.fail(
            new MiplibExtractTimeoutError({
              archivePath,
              timeout: Duration.format(MIPLIB_EXTRACT_TIMEOUT),
            }),
          ),
      }),
    ),
)

const installInstances = Effect.fn("miplib.setup.installInstances")(function* (): Effect.fn.Return<
  number,
  MiplibSetupError | HttpClientError.HttpClientError | PlatformError.PlatformError,
  HttpClient.HttpClient | FileSystem.FileSystem | ChildProcessSpawner.ChildProcessSpawner | Paths | Scope.Scope
> {
  const fs = yield* FileSystem.FileSystem
  const paths = yield* Paths
  const tempZip = yield* fs.makeTempFileScoped({
    directory: paths.miplibDataDir,
    prefix: "benchmark-",
    suffix: ".zip",
  })
  const stagingDir = yield* fs.makeTempDirectoryScoped({
    directory: paths.miplibDataDir,
    prefix: "instances-staging-",
  })
  yield* downloadFile(MIPLIB_BENCHMARK_URL, tempZip)
  yield* extractArchive(tempZip, stagingDir)
  const extracted = yield* readInstanceNames(stagingDir)
  if (extracted.length === 0) {
    return yield* new MiplibEmptyArchiveError({ archivePath: tempZip })
  }
  yield* fs.remove(paths.miplibInstancesDir, { recursive: true, force: true })
  yield* fs.rename(stagingDir, paths.miplibInstancesDir)
  return extracted.length
}, Effect.scoped)

const installSolutions = Effect.fn("miplib.setup.installSolutions")(function* (): Effect.fn.Return<
  void,
  DownloadError,
  HttpClient.HttpClient | FileSystem.FileSystem | Paths | Scope.Scope
> {
  const fs = yield* FileSystem.FileSystem
  const paths = yield* Paths
  const tempFile = yield* fs.makeTempFileScoped({
    directory: paths.miplibDataDir,
    prefix: "miplib2017-",
    suffix: ".solu",
  })
  yield* downloadFile(MIPLIB_SOLUTIONS_URL, tempFile)
  yield* fs.rename(tempFile, paths.miplibSolutionsPath)
}, Effect.scoped)

export const getMiplibStatus: Effect.Effect<
  MiplibStatus,
  PlatformError.PlatformError,
  FileSystem.FileSystem | Paths
> = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem
  const paths = yield* Paths
  const [instances, hasSolutions] = yield* Effect.all(
    [readInstanceNames(), fs.exists(paths.miplibSolutionsPath)],
    { concurrency: "unbounded" },
  )
  const instanceCount = instances.length
  return {
    instanceCount,
    hasSolutions,
    ready: instanceCount >= MIPLIB_BENCHMARK_INSTANCE_COUNT && hasSolutions,
  }
})

export const setupMiplib: Effect.Effect<
  MiplibSetupResult,
  MiplibSetupError | HttpClientError.HttpClientError | PlatformError.PlatformError,
  HttpClient.HttpClient | FileSystem.FileSystem | ChildProcessSpawner.ChildProcessSpawner | Paths
> = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem
  const paths = yield* Paths
  const status = yield* getMiplibStatus
  const downloadedInstances = status.instanceCount < MIPLIB_BENCHMARK_INSTANCE_COUNT
  const downloadedSolutions = !status.hasSolutions
  const skipped = !downloadedInstances && !downloadedSolutions

  if (!skipped) {
    yield* fs.makeDirectory(paths.miplibDataDir, { recursive: true })
  }

  let instanceCount = status.instanceCount
  if (downloadedInstances) {
    instanceCount = yield* installInstances()
  }

  if (downloadedSolutions) {
    yield* installSolutions()
  }

  return {
    instanceCount,
    downloadedInstances,
    downloadedSolutions,
    skipped,
  }
})
