import { describe, expect } from "bun:test"
import { Array, Context, Duration, Effect, FileSystem, Layer, Option, Path, Schedule, Schema } from "effect"
import { HttpServer } from "effect/http"
import { SqlClient, SqlSchema } from "effect/sql"

import { DATA_SOURCES, OptClient, type SweepDefinition, defineSweep } from "#shared"
import { SweepFileLoader } from "../src/adapters/sweep-file.ts"
import { runSweepApply, runSweepPlan } from "../src/cli/sweep.ts"
import { makeDbLayer } from "../src/db/index.ts"
import { Paths } from "../src/paths.ts"
import { serverLayer } from "../src/server/server.ts"
import { effectTest } from "./run.ts"
import { valueOf } from "./option.ts"
import { sharedSweepModulePath, toyMipPath } from "./paths.ts"

// minimize -6a - 3b - 5c s.t. 3a + 2b + 3c <= 5, a, b, c binary
// LP relaxation: a = 1, b = 0, c = 2/3, objective = -9.333... (b is the unique zero integer col).
// MIP optimum: a = b = 1, objective = -9. With b fixed to 0: a = 1, objective = -6.
const trapMps = Array.join(
  [
    "NAME          TRAP",
    "ROWS",
    " N  OBJ",
    " L  R1",
    "COLUMNS",
    "    MARK0000  'MARKER'                 'INTORG'",
    "    A         OBJ       -6.0",
    "    A         R1         3.0",
    "    B         OBJ       -3.0",
    "    B         R1         2.0",
    "    C         OBJ       -5.0",
    "    C         R1         3.0",
    "    MARK0001  'MARKER'                 'INTEND'",
    "RHS",
    "    RHS1      R1         5.0",
    "BOUNDS",
    " BV BND1      A",
    " BV BND1      B",
    " BV BND1      C",
    "ENDATA",
    "",
  ],
  "\n",
)

const infeasibleMps = Array.join(
  [
    "NAME          INFEAS",
    "ROWS",
    " N  OBJ",
    " L  R1",
    "COLUMNS",
    "    X         OBJ       -1.0",
    "    X         R1         1.0",
    "RHS",
    "    RHS1      R1        -1.0",
    "ENDATA",
    "",
  ],
  "\n",
)

const toJson = Schema.encodeSync(Schema.fromJsonString(Schema.String))
const toJsonValue = Schema.encodeSync(Schema.fromJsonString(Schema.Unknown))

const renderSweepModule = (body: ReadonlyArray<string>): string =>
  Array.join(
    [
      `import { defineSweep } from ${toJson(sharedSweepModulePath)}`,
      "",
      "export default [",
      ...body,
      "]",
      "",
    ],
    "\n",
  )

const startServer = Effect.fn("tests.data-sources.startServer")(function* (dbPath: string) {
  const context = yield* Layer.build(serverLayer({ port: 0, dbPath, maxCores: 2 }))
  return HttpServer.formatAddress(Context.get(context, HttpServer.HttpServer).address)
})

const waitForSweepSettled = Effect.fn("tests.data-sources.waitForSweepSettled")(function* (
  sweepId: string,
  expectedRows: number,
) {
  const client = yield* OptClient
  return yield* client.jobs.listJobs({ query: { scope: "sweep", sweepId } }).pipe(
    Effect.repeat({
      schedule: Schedule.spaced(Duration.millis(100)),
      until: ({ jobs }) =>
        jobs.length === expectedRows &&
        Array.every(jobs, (job) => job.status !== "queued" && job.status !== "running"),
    }),
    Effect.timeoutOrElse({
      duration: Duration.seconds(15),
      orElse: () => Effect.die(new Error(`Timed out waiting for sweep ${sweepId}`)),
    }),
  )
})

// The "lp" source sweep: its id is fixed by DATA_SOURCES. Solution files land in the scratch
// OPT_PATH the test preload sets.
const lpSourceId = DATA_SOURCES.lp
const readerId = "rf-test"

const lpSource = (modelPath: string, version: string): SweepDefinition =>
  defineSweep({
    id: lpSourceId,
    name: "LP source",
    models: [{ path: modelPath }],
    parameters: { relax: true, writeSolution: true, threads: 1, version },
  })

const relaxAndFixReader = (modelPaths: ReadonlyArray<string>): SweepDefinition =>
  defineSweep({
    id: readerId,
    name: "Relax-and-fix reader",
    models: [{ path: modelPaths[0] ?? "" }, ...Array.map(modelPaths.slice(1), (path) => ({ path }))],
    parameters: [
      { heuristic: "relax-and-fix", fixingRatio: 1, seed: 0, threads: 1 },
      { heuristic: "relax-and-fix", fixingRatio: 1, seed: 1, threads: 1 },
      { heuristic: "relax-and-fix", fixingRatio: 1, selection: "lp-rank", threads: 1 },
    ],
  })

const singleReader = (modelPaths: ReadonlyArray<string>): SweepDefinition =>
  defineSweep({ ...relaxAndFixReader(modelPaths), parameters: { heuristic: "relax-and-fix", threads: 1 } })

// A scratch directory with the toy models and a server on its own database.
const setUp = Effect.fn("tests.data-sources.setUp")(function* () {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const dir = yield* fs.makeTempDirectoryScoped({ prefix: "opt-sources-test-" }).pipe(Effect.orDie)
  const trapPath = path.join(dir, "trap.mps")
  const infeasiblePath = path.join(dir, "infeasible.mps")
  yield* fs.writeFileString(trapPath, trapMps).pipe(Effect.orDie)
  yield* fs.writeFileString(infeasiblePath, infeasibleMps).pipe(Effect.orDie)
  const dbPath = path.join(dir, "opt.db")
  const baseUrl = yield* startServer(dbPath).pipe(Effect.orDie)
  const layer = Layer.merge(SweepFileLoader.layer, OptClient.layer(baseUrl))
  return { dir, dbPath, trapPath, infeasiblePath, layer }
})

const writeSweepFile = Effect.fn("tests.data-sources.writeSweepFile")(function* (
  dir: string,
  name: string,
  sweeps: ReadonlyArray<SweepDefinition>,
) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const file = path.join(dir, name)
  const body = Array.map(sweeps, (sweep) => `  defineSweep(${toJsonValue(sweep)}),`)
  yield* fs.writeFileString(file, renderSweepModule(body))
  return file
})

const applyAndSettle = Effect.fn("tests.data-sources.applyAndSettle")(function* (
  file: string,
  id: string,
  expectedRows: number,
) {
  yield* runSweepApply({ id: Option.some(id), file })
  return yield* waitForSweepSettled(id, expectedRows)
})

const sweepBlock = (lines: ReadonlyArray<string>): ReadonlyArray<string> => ["  defineSweep({", ...lines, "  }),"]

describe("data sources", () => {
  effectTest("rejects sweep files whose source sweeps are ambiguous, read a source, or are absent", function* () {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const dir = yield* fs.makeTempDirectoryScoped({ prefix: "opt-sources-load-test-" })
    const models = `    models: [{ path: ${toJson(toyMipPath)} }],`
    const writeModule = (name: string, blocks: ReadonlyArray<ReadonlyArray<string>>) => {
      const file = path.join(dir, name)
      return fs.writeFileString(file, renderSweepModule(blocks.flat())).pipe(Effect.as(file))
    }

    const ambiguousFile = yield* writeModule("ambiguous.sweeps.ts", [
      sweepBlock([`    id: ${toJson(lpSourceId)},`, '    name: "Two jobs per instance",', models, "    parameters: [{ relax: true }, { relax: false }],"]),
    ])
    const absentFile = yield* writeModule("absent.sweeps.ts", [
      sweepBlock(['    id: "reader",', '    name: "Reader",', models, "    parameters: { heuristic: 'relax-and-fix' },"]),
    ])
    const sourceReadsFile = yield* writeModule("source-reads.sweeps.ts", [
      sweepBlock([`    id: ${toJson(lpSourceId)},`, '    name: "Reads itself",', models, "    parameters: { heuristic: 'relax-and-fix' },"]),
    ])

    const load = (filePath: string) =>
      SweepFileLoader.use((loader) => loader.load(filePath)).pipe(Effect.provide(SweepFileLoader.layer))

    const ambiguousError = yield* Effect.flip(load(ambiguousFile))
    const absentError = yield* Effect.flip(load(absentFile))
    const sourceReadsError = yield* Effect.flip(load(sourceReadsFile))
    const paths = yield* Paths
    const repoSweeps = yield* load(path.join(paths.repositoryDir, "opt.sweeps.ts"))

    expect(ambiguousError._tag).toBe("AmbiguousSourceSweepError")
    expect(ambiguousError.message).toContain(lpSourceId)
    expect(absentError._tag).toBe("UnknownSourceSweepError")
    expect(absentError.message).toContain(lpSourceId)
    expect(sourceReadsError._tag).toBe("SourceSweepNeedsSourceError")

    // The repository's source sweeps load first, in phase 1.
    expect(Array.map(repoSweeps.slice(0, 2), (sweep) => sweep.id)).toEqual([DATA_SOURCES.lp, DATA_SOURCES.incumbent])
  })

  effectTest("one apply from an empty database runs the source sweep, then its readers", function* () {
    const fixture = yield* setUp()
    const file = yield* writeSweepFile(fixture.dir, "opt.sweeps.ts", [
      relaxAndFixReader([fixture.trapPath]),
      lpSource(fixture.trapPath, "v1"),
    ])
    const result = yield* Effect.gen(function* () {
      const plans = yield* runSweepApply({ id: Option.none(), file })
      const reader = yield* waitForSweepSettled(readerId, 3)
      const source = yield* waitForSweepSettled(lpSourceId, 1)
      return { plans, source: source.jobs[0], reader: reader.jobs }
    }).pipe(Effect.provide(fixture.layer))

    expect(Array.map(result.plans, (plan) => [plan.sweepId, plan.missing])).toEqual([
      [lpSourceId, 1],
      [readerId, 3],
    ])
    expect(result.source?.status).toBe("done")
    const sourceCompletedAt = valueOf(result.source?.completedAt)
    expect(sourceCompletedAt).not.toBe("")
    for (const readerRow of result.reader) {
      expect(readerRow.status).toBe("done")
      expect(readerRow.sourceRefs).toEqual(Option.some(toJsonValue({ lp: result.source?.ref })))
      // Started only once the source finished, and read its LP solution.
      expect(Option.getOrThrow(readerRow.startedAt) >= sourceCompletedAt).toBe(true)
      expect(readerRow.numFixed).toEqual(Option.some(1))
    }
  })

  effectTest("runs relax-and-fix from the lp source and records its ref by name", function* () {
    const fixture = yield* setUp()
    const file = yield* writeSweepFile(fixture.dir, "opt.sweeps.ts", [
      relaxAndFixReader([fixture.trapPath]),
      lpSource(fixture.trapPath, "v1"),
    ])
    const result = yield* Effect.gen(function* () {
      const source = yield* applyAndSettle(file, lpSourceId, 1)
      const reader = yield* applyAndSettle(file, readerId, 3)
      const plans = yield* runSweepPlan({ id: Option.none(), file, verbose: false })
      return { source, reader, plans }
    }).pipe(Effect.provide(fixture.layer))

    const sourceRow = result.source.jobs[0]
    expect(sourceRow?.solutionSaved).toEqual(Option.some(true))
    expect(sourceRow?.sourceRefs).toEqual(Option.none())
    expect(result.reader.jobs).toHaveLength(3)
    for (const readerRow of result.reader.jobs) {
      expect(readerRow.status).toBe("done")
      expect(readerRow.sourceRefs).toEqual(Option.some(toJsonValue({ lp: sourceRow?.ref })))
      // b is the relaxation's only zero; fixing it leaves a = 1 at -6 instead of the MIP's -9.
      expect(readerRow.numFixed).toEqual(Option.some(1))
      expect(Option.getOrThrow(readerRow.objectiveValue)).toBeCloseTo(-6)
      expect(readerRow.lpLowerBound).toEqual(Option.none())
      expect(readerRow.lpTimeSec).toEqual(Option.none())
    }
    // Source sweeps plan first even when declared after their readers.
    expect(Array.map(result.plans, (plan) => plan.sweepId)).toEqual([lpSourceId, readerId])

    const LpObjectiveRow = Schema.Struct({ lpObjective: Schema.Finite })
    const joined = yield* SqlClient.SqlClient.use((sql) =>
      SqlSchema.findAll({
        Request: Schema.String,
        Result: LpObjectiveRow,
        execute: (sweepId) => sql`
          SELECT s.objective_value AS lpObjective
          FROM jobs j JOIN jobs s ON s.ref = json_extract(j.source_refs, '$.lp')
          WHERE j.sweep_id = ${sweepId}
        `,
      })(readerId),
    ).pipe(Effect.provide(makeDbLayer(fixture.dbPath)))
    expect(Array.map(joined, (row) => row.lpObjective)).toEqual([-28 / 3, -28 / 3, -28 / 3])
  })

  effectTest("fails a reader whose instance the source does not list, or whose source has no solution", function* () {
    const fixture = yield* setUp()
    const file = yield* writeSweepFile(fixture.dir, "opt.sweeps.ts", [
      lpSource(fixture.infeasiblePath, "v1"),
      singleReader([fixture.infeasiblePath, fixture.trapPath]),
    ])
    const result = yield* Effect.gen(function* () {
      const source = yield* applyAndSettle(file, lpSourceId, 1)
      const reader = yield* applyAndSettle(file, readerId, 2)
      return { source: source.jobs[0], reader: reader.jobs }
    }).pipe(Effect.provide(fixture.layer))

    expect(result.source?.hasSolution).toEqual(Option.some(false))
    const byInstance = (instance: string) =>
      Array.findFirst(result.reader, (job) => Option.isSome(job.instance) && job.instance.value === instance)
    const noSolution = Option.getOrThrow(byInstance("infeasible"))
    expect(noSolution.status).toBe("failed")
    expect(noSolution.sourceRefs).toEqual(Option.some(toJsonValue({ lp: result.source?.ref })))
    expect(Option.getOrThrow(noSolution.error)).toContain("SourceJobNoSolutionError")
    expect(noSolution.lpTimeSec).toEqual(Option.none())
    const unlisted = Option.getOrThrow(byInstance("trap"))
    expect(unlisted.status).toBe("failed")
    expect(unlisted.sourceRefs).toEqual(Option.none())
    expect(Option.getOrThrow(unlisted.error)).toContain("SourceJobMissingError")
  })

  effectTest("bumping the source's version marks every reader job missing", function* () {
    const fixture = yield* setUp()
    const v1 = yield* writeSweepFile(fixture.dir, "v1.sweeps.ts", [
      lpSource(fixture.trapPath, "v1"),
      relaxAndFixReader([fixture.trapPath]),
    ])
    const v2 = yield* writeSweepFile(fixture.dir, "v2.sweeps.ts", [
      lpSource(fixture.trapPath, "v2"),
      relaxAndFixReader([fixture.trapPath]),
    ])
    const plans = yield* Effect.gen(function* () {
      yield* applyAndSettle(v1, lpSourceId, 1)
      yield* applyAndSettle(v1, readerId, 3)
      return yield* runSweepPlan({ id: Option.none(), file: v2, verbose: false })
    }).pipe(Effect.provide(fixture.layer))
    expect(plans[0]).toMatchObject({ sweepId: lpSourceId, missing: 1, orphaned: 1 })
    expect(plans[1]).toMatchObject({ sweepId: readerId, missing: 3, orphaned: 3 })
  })
})
