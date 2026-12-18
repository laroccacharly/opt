import { Array, Effect, FileSystem, Option, type PlatformError, pipe, Record, Schema } from "effect"
import { Digest } from "effect/crypto"

import type { DataSourceName } from "#shared/constants"
import { sourceProvidedBy } from "#shared/data-sources"
import {
  AmbiguousSourceSweepError,
  InvalidJobThreadsError,
  InvalidSweepDefinitionError,
  type MiplibNotSetupError,
  ModelFileNotFoundError,
  UnknownMiplibInstanceError,
} from "#shared/errors"
import type { DecodedParameters } from "#shared/parameters"
import { type DecodedSweepDefinition, SweepDefinition, type SweepModel } from "#shared/sweep"

import { MODEL_HASH_CONCURRENCY } from "../constants.ts"
import type { Paths } from "../paths.ts"
import { type NativeSolver, highsVersion } from "../solve/index.ts"
import { listMiplibInstances, resolveMiplibInstancePath } from "../miplib/index.ts"
import { instanceFromPath } from "../worker/index.ts"
import type { ExpandedSweepJob, SourceJobs } from "./diff.ts"
import { computeInputHash } from "./input-hash.ts"
import { type SweepSourcesError, parameterNeeds, validateAndOrderSweeps } from "./sources.ts"

export interface ExpandedSweep {
  readonly id: string
  readonly name: string
  readonly jobs: ReadonlyArray<ExpandedSweepJob>
}

export type SweepExpandError =
  | InvalidSweepDefinitionError
  | SweepSourcesError
  | UnknownMiplibInstanceError
  | MiplibNotSetupError
  | ModelFileNotFoundError
  | InvalidJobThreadsError
  | PlatformError.PlatformError

interface ResolvedModel {
  readonly model: string
  readonly instance: string
  readonly path: string
}

interface HashedModel extends ResolvedModel {
  readonly sha256: string
}

const hashModelFile = Effect.fn("sweeps.expand.hashModelFile")(function* (
  model: ResolvedModel,
  cache: Map<string, string>,
): Effect.fn.Return<
  HashedModel,
  ModelFileNotFoundError | PlatformError.PlatformError,
  Digest.Digest | FileSystem.FileSystem
> {
  const cached = cache.get(model.path)
  if (cached !== undefined) {
    return { ...model, sha256: cached }
  }
  const fs = yield* FileSystem.FileSystem
  if (!(yield* fs.exists(model.path))) {
    return yield* new ModelFileNotFoundError({ path: model.path })
  }
  const digest = yield* Digest.Digest
  const contents = yield* fs.readFile(model.path)
  const sha256 = yield* digest.digestHex(Digest.sha256, contents)
  cache.set(model.path, sha256)
  return { ...model, sha256 }
})

const decodeSweep = (raw: SweepDefinition) =>
  Schema.decodeEffect(SweepDefinition)(raw).pipe(
    Effect.mapError((error) => new InvalidSweepDefinitionError({ message: error.message })),
  )

const checkSweepThreads = (sweeps: ReadonlyArray<DecodedSweepDefinition>, maxCores: number) => {
  const tooMany = pipe(
    sweeps,
    Array.flatMap((sweep) => Array.ensure(sweep.parameters)),
    Array.map((parameters) => parameters.threads),
    Array.findFirst((threads) => threads > maxCores),
  )
  if (Option.isSome(tooMany)) {
    return Effect.fail(new InvalidJobThreadsError({ requested: tooMany.value, maxCores }))
  }
  return Effect.void
}

const resolveMiplibModel = (
  name: string,
): Effect.Effect<
  ResolvedModel,
  UnknownMiplibInstanceError | MiplibNotSetupError | PlatformError.PlatformError,
  FileSystem.FileSystem | Paths
> =>
  resolveMiplibInstancePath(name).pipe(
    Effect.map((path): ResolvedModel => ({ model: name, instance: name, path })),
    Effect.catchTag("MiplibInstanceNotFoundError", (error) =>
      Effect.fail(new UnknownMiplibInstanceError({ instance: error.instance })),
    ),
  )

const resolveModelEntry = (
  entry: SweepModel,
): Effect.Effect<
  ResolvedModel,
  UnknownMiplibInstanceError | MiplibNotSetupError | PlatformError.PlatformError,
  FileSystem.FileSystem | Paths
> => {
  if ("miplib" in entry) {
    return resolveMiplibModel(entry.miplib)
  }
  return Effect.succeed({
    model: entry.path,
    instance: instanceFromPath(entry.path),
    path: entry.resolvedPath ?? entry.path,
  })
}

const expandModels = (
  models: "miplib" | ReadonlyArray<SweepModel>,
): Effect.Effect<
  ReadonlyArray<ResolvedModel>,
  UnknownMiplibInstanceError | MiplibNotSetupError | PlatformError.PlatformError,
  FileSystem.FileSystem | Paths
> => {
  if (models === "miplib") {
    return listMiplibInstances.pipe(
      Effect.flatMap((names) => Effect.forEach(names, resolveMiplibModel, { concurrency: "unbounded" })),
    )
  }
  return Effect.forEach(models, resolveModelEntry, { concurrency: "unbounded" })
}

const checkDuplicateInputHashes = (
  sweepId: string,
  jobs: ReadonlyArray<ExpandedSweepJob>,
): Effect.Effect<void, InvalidSweepDefinitionError> => {
  const seen = new Set<string>()
  for (const job of jobs) {
    if (seen.has(job.inputHash)) {
      return Effect.fail(
        new InvalidSweepDefinitionError({
          message: `Sweep "${sweepId}" contains duplicate job for model "${job.model}"`,
        }),
      )
    }
    seen.add(job.inputHash)
  }
  return Effect.void
}

// Each source sweep's jobs by model, to look up each phase 2 job's source job.
type SourceIndex = Map<DataSourceName, ReadonlyMap<string, ExpandedSweepJob>>

// A source sweep has one job per instance, so each phase 2 job matches at most one.
const indexSourceJobs = (
  sweep: ExpandedSweep,
): Effect.Effect<ReadonlyMap<string, ExpandedSweepJob>, AmbiguousSourceSweepError> => {
  const bySha = new Map<string, ExpandedSweepJob>()
  for (const job of sweep.jobs) {
    if (bySha.has(job.modelSha256)) {
      return Effect.fail(new AmbiguousSourceSweepError({ sweepId: sweep.id, model: job.model }))
    }
    bySha.set(job.modelSha256, job)
  }
  return Effect.succeed(bySha)
}

// Adds a source sweep to the index; other sweeps leave it unchanged.
const indexIfSource = (
  sweep: ExpandedSweep,
  index: SourceIndex,
): Effect.Effect<void, AmbiguousSourceSweepError> =>
  Option.match(sourceProvidedBy(sweep.id), {
    onNone: () => Effect.void,
    onSome: (name) =>
      indexSourceJobs(sweep).pipe(
        Effect.map((jobsBySha) => {
          index.set(name, jobsBySha)
        }),
      ),
  })

type SourceJobEntry = readonly [DataSourceName, ExpandedSweepJob]

// The source jobs a job reads: for each need, the source sweep's job for the same model, if any.
const sourceJobsFor = (
  parameters: DecodedParameters,
  model: HashedModel,
  index: SourceIndex,
): ReadonlyArray<SourceJobEntry> =>
  Array.flatMap(parameterNeeds(parameters), (name): ReadonlyArray<SourceJobEntry> => {
    const job = index.get(name)?.get(model.sha256)
    if (job === undefined) {
      return []
    }
    return [[name, job]]
  })

const toSourceJobs = (entries: ReadonlyArray<SourceJobEntry>): SourceJobs => Record.fromEntries(entries)

const buildExpandedJob = (
  sweepId: string,
  model: HashedModel,
  parameters: DecodedParameters,
  version: string,
  sources: ReadonlyArray<SourceJobEntry>,
): Effect.Effect<ExpandedSweepJob, never, Digest.Digest> =>
  computeInputHash({
    modelSha256: model.sha256,
    parameters,
    highsVersion: version,
    sourceInputHashes: Array.map(sources, ([name, job]) => [name, job.inputHash] as const),
  }).pipe(
    Effect.map(
      (inputHash): ExpandedSweepJob => ({
        inputHash,
        ref: `${sweepId}/${inputHash}`,
        sweepId,
        model: model.model,
        modelSha256: model.sha256,
        instance: model.instance,
        path: model.path,
        parameters,
        sources: toSourceJobs(sources),
      }),
    ),
  )

const expandOneSweep = Effect.fn("sweeps.expand.expandOneSweep")(function* (
  sweep: DecodedSweepDefinition,
  version: string,
  hashCache: Map<string, string>,
  index: SourceIndex,
): Effect.fn.Return<
  ExpandedSweep,
  | InvalidSweepDefinitionError
  | UnknownMiplibInstanceError
  | MiplibNotSetupError
  | ModelFileNotFoundError
  | PlatformError.PlatformError,
  Digest.Digest | FileSystem.FileSystem | Paths
> {
  const resolved = yield* expandModels(sweep.models)
  const models = yield* Effect.forEach(resolved, (model) => hashModelFile(model, hashCache), {
    concurrency: MODEL_HASH_CONCURRENCY,
  })
  const parameterSets = Array.ensure(sweep.parameters)
  const pairs = Array.flatMap(models, (model) => Array.map(parameterSets, (parameters) => ({ model, parameters })))
  const jobs = yield* Effect.forEach(
    pairs,
    ({ model, parameters }) =>
      buildExpandedJob(sweep.id, model, parameters, version, sourceJobsFor(parameters, model, index)),
    { concurrency: "unbounded" },
  )
  yield* checkDuplicateInputHashes(sweep.id, jobs)
  return { id: sweep.id, name: sweep.name, jobs }
})

// Source sweeps first, so a phase 2 sweep can match its jobs against theirs.
export const expandSweeps = Effect.fn("sweeps.expand.expandSweeps")(function* (
  rawSweeps: ReadonlyArray<SweepDefinition>,
  maxCores: number,
): Effect.fn.Return<
  ReadonlyArray<ExpandedSweep>,
  SweepExpandError,
  NativeSolver | Digest.Digest | FileSystem.FileSystem | Paths
> {
  const decoded = yield* Effect.forEach(rawSweeps, decodeSweep, { concurrency: 1 })
  const ordered = yield* validateAndOrderSweeps(decoded)
  yield* checkSweepThreads(decoded, maxCores)
  const version = yield* highsVersion
  // Source and phase 2 sweeps often list the same instances; each file is hashed once.
  const hashCache = new Map<string, string>()
  const index: SourceIndex = new Map()
  const expanded: ExpandedSweep[] = []
  for (const sweep of ordered) {
    const one = yield* expandOneSweep(sweep, version, hashCache, index)
    yield* indexIfSource(one, index)
    expanded.push(one)
  }
  return expanded
})
