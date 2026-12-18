import { Array, Effect, Schema, String } from "effect"
import { SecureRandom } from "effect/crypto"

import { type DecodedJobRequest, JobRequest } from "#shared/job"
import { InvalidJobThreadsError, InvalidSolveArgumentError } from "#shared/errors"

// A request the pool took on: decoded, within its cores, with a ref and an instance.
export interface AcceptedJob {
  readonly ref: string
  readonly request: DecodedJobRequest
}

const decodeJobRequest = (request: JobRequest) =>
  Schema.decodeEffect(JobRequest)(request).pipe(
    Effect.mapError((error) => new InvalidSolveArgumentError({ message: error.message })),
  )

// `air05.mps.gz` is the instance `air05`.
export const instanceFromPath = (path: string): string =>
  String.replace(Array.lastNonEmpty(String.split(path, "/")), /\.mps(\.gz)?$/u, "")

const ensureFitsCores = (request: DecodedJobRequest, maxCores: number) => {
  const requested = request.parameters.threads
  if (requested > maxCores) {
    return Effect.fail(new InvalidJobThreadsError({ requested, maxCores }))
  }
  return Effect.void
}

const newRef = SecureRandom.SecureRandom.use((random) => random.uuidV4())

export const acceptJobRequest = Effect.fn("worker.request.acceptJobRequest")(function* (
  raw: JobRequest,
  maxCores: number,
): Effect.fn.Return<AcceptedJob, InvalidJobThreadsError | InvalidSolveArgumentError, SecureRandom.SecureRandom> {
  const request = yield* decodeJobRequest(raw)
  yield* ensureFitsCores(request, maxCores)
  const ref = request.ref ?? (yield* newRef)
  return {
    ref,
    request: { ...request, ref, instance: request.instance ?? instanceFromPath(request.path) },
  }
})
