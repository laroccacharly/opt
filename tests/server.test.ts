import { describe, expect } from "bun:test"
import { Array, Context, Duration, Effect, FileSystem, Layer, Number, Option, Order, Path, Schedule, Schema } from "effect"
import { HttpClient, HttpServer } from "effect/http"

import { Comparison, OptClient } from "#shared"
import { defaultParameters } from "#shared/parameters"
import { insertJob, makeDbLayer, recordJobStarted } from "../src/db/index.ts"
import { serverLayer } from "../src/server/server.ts"
import { nowIso } from "../src/time.ts"
import { effectTest } from "./run.ts"
import { valueOf } from "./option.ts"
import { toyLpPath, toyMipPath } from "./paths.ts"

const decodeComparisons = Schema.Array(Comparison).pipe(
  Schema.toCodecJson,
  Schema.fromJsonString,
  Schema.decodeUnknownEffect,
)

// The page's bundle script.
const refsOf = (jobs: ReadonlyArray<{ readonly ref: string }>) => Array.map(jobs, (job) => job.ref)

const SCRIPT_SRC = /src="(\/[^"]+\.js)"/u

// A job left running by a server that died, which the next server must close.
const orphanRows = Effect.gen(function* () {
  yield* insertJob("orphan", {
    path: toyMipPath,
    parameters: { ...defaultParameters, jobTimeLimitSec: 10, writeSolution: false },
  })
  const startedAt = yield* nowIso
  yield* recordJobStarted("orphan", startedAt)
})

const seedOrphan = (dbPath: string) => orphanRows.pipe(Effect.provide(makeDbLayer(dbPath)))

// A queued row inserted directly so we can inspect active sweep summaries deterministically.
const seedActiveSweep = (dbPath: string) =>
  insertJob("active-sweep/queued", {
    path: toyMipPath,
    sweepId: "active-sweep",
    parameters: { ...defaultParameters, jobTimeLimitSec: 10, writeSolution: false },
  }).pipe(Effect.provide(makeDbLayer(dbPath)))

const startServer = Effect.fn("tests.server.startServer")(function* (dbPath: string) {
  const context = yield* Layer.build(serverLayer({ port: 0, dbPath, maxCores: 2 }))
  return HttpServer.formatAddress(Context.get(context, HttpServer.HttpServer).address)
})

const waitForSweep = Effect.fn("tests.server.waitForSweep")(function* (sweepId: string, count: number) {
  const client = yield* OptClient
  return yield* client.jobs.listJobs({ query: { scope: "sweep", sweepId } }).pipe(
    Effect.repeat({
      schedule: Schedule.spaced(Duration.millis(100)),
      until: ({ jobs }) =>
        jobs.length === count && Array.every(jobs, (job) => job.status !== "queued" && job.status !== "running"),
    }),
    Effect.timeoutOrElse({
      duration: Duration.seconds(15),
      orElse: () => Effect.die(new Error(`Timed out waiting for sweep ${sweepId}`)),
    }),
  )
})

const fetchText = Effect.fn("tests.server.fetchText")(function* (url: string) {
  const client = yield* HttpClient.HttpClient
  const response = yield* client.get(url)
  return { status: response.status, text: yield* response.text }
})

const exercise = Effect.fn("tests.server.exercise")(function* (
  baseUrl: string, dbPath: string,
) {
  const client = yield* OptClient
  const page = yield* fetchText(`${baseUrl}/`)
  const script = SCRIPT_SRC.exec(page.text)?.[1] ?? "/missing.js"
  const bundle = yield* fetchText(`${baseUrl}${script}`)
  const deepLink = yield* fetchText(`${baseUrl}/sweeps/e2e`)
  const jobsWithoutScope = yield* fetchText(`${baseUrl}/api/jobs`)
  const sweepScopeWithoutId = yield* fetchText(`${baseUrl}/api/jobs?scope=sweep`)

  // Before any sweep exists, there is no latest sweep.
  const latestWithoutSweeps = yield* client.jobs.listJobs({ query: { scope: "latest" } })
  const histogramsWithoutSweeps = yield* client.charts.listHistograms({ query: { scope: "latest" } })

  const submitted = yield* client.jobs.submitJobs({
    payload: {
      jobs: [
        {
          path: toyMipPath,
          sweepId: "e2e",
          ref: "e2e/mip",
          parameters: { timeLimitSec: 5, relax: true, jobTimeLimitSec: 10 },
        },
        { path: toyLpPath, sweepId: "e2e", ref: "e2e/lp", parameters: { jobTimeLimitSec: 10 } },
        { path: "/no/such/model.mps", sweepId: "e2e", ref: "e2e/missing", parameters: { jobTimeLimitSec: 10 } },
      ],
    },
  })
  const e2eResult = yield* waitForSweep("e2e", 3)

  yield* client.jobs.submitJobs({
    payload: {
      jobs: [
        { path: toyMipPath, sweepId: "e2e-2", ref: "e2e-2/mip-a", parameters: { jobTimeLimitSec: 10 } },
        { path: toyMipPath, sweepId: "e2e-2", ref: "e2e-2/mip-b", parameters: { jobTimeLimitSec: 10 } },
        {
          path: toyMipPath,
          sweepId: "e2e-2",
          ref: "e2e-2/mip-relaxed",
          parameters: { relax: true, jobTimeLimitSec: 10 },
        },
        { path: "/no/such/model.mps", sweepId: "e2e-2", ref: "e2e-2/missing", parameters: { jobTimeLimitSec: 10 } },
      ],
    },
  })
  yield* waitForSweep("e2e-2", 4)

  const sweeps = yield* client.jobs.listSweeps()
  const health = yield* client.jobs.health()
  const comparisons = yield* client.charts.listComparisons({
    query: { sweepIds: ["e2e-2", "no-such-sweep", "e2e"], metrics: ["objectiveValue", "optimal"] },
  })
  const orderedComparisons = yield* client.charts.listComparisons({
    query: { sweepIds: ["e2e", "e2e-2", "active-sweep"], metrics: ["runtimeSec"], orders: { "e2e-2": 1, "active-sweep": 2 } },
  })
  const comparisonsWithoutSweeps = yield* client.charts.listComparisons({
    query: { sweepIds: [], metrics: ["runtimeSec"] },
  })
  const oneSweepComparison = yield* fetchText(`${baseUrl}/api/comparisons?sweepIds=e2e&metrics=runtimeSec`)
  const latestDefault = yield* client.jobs.listJobs({ query: { scope: "latest" } })
  const latestHistograms = yield* client.charts.listHistograms({ query: { scope: "latest" } })
  const latestIdAsc = yield* client.jobs.listJobs({
    query: { scope: "latest", sort: "id", descending: false },
  })
  const latestObjAsc = yield* client.jobs.listJobs({
    query: { scope: "latest", sort: "objectiveValue", descending: false },
  })
  const latestObjDesc = yield* client.jobs.listJobs({
    query: { scope: "latest", sort: "objectiveValue", descending: true },
  })
  const latestFailed = yield* client.jobs.listJobs({
    query: { scope: "latest", status: "failed" },
  })
  const allJobs = yield* client.jobs.listJobs({ query: { scope: "all" } })
  const failed = yield* client.jobs.listJobs({ query: { scope: "all", status: "failed" } })
  const byInstance = yield* client.jobs.listJobs({ query: { scope: "all", instance: "toy-l" } })
  const mip = yield* client.jobs.getJob({ query: { ref: "e2e/mip" } })
  const orphan = yield* client.jobs.getJob({ query: { ref: "orphan" } })
  const missing = yield* Effect.flip(client.jobs.getJob({ query: { ref: "nope" } }))
  const tooManyThreads = yield* Effect.flip(
    client.jobs.submitJobs({ payload: { jobs: [{ path: toyMipPath, parameters: { threads: 64 } }] } }),
  )

  yield* seedActiveSweep(dbPath)
  const sweepsWithActive = yield* client.jobs.listSweeps()
  const latestActive = yield* client.jobs.listJobs({ query: { scope: "latest" } })

  return {
    page,
    bundle,
    deepLink,
    jobsWithoutScope,
    sweepScopeWithoutId,
    latestWithoutSweeps,
    submitted,
    jobs: e2eResult.jobs,
    sweeps,
    health,
    comparisons,
    orderedComparisons,
    comparisonsWithoutSweeps,
    oneSweepComparison,
    latestDefault,
    latestHistograms,
    histogramsWithoutSweeps,
    latestIdAsc,
    latestObjAsc,
    latestObjDesc,
    latestFailed,
    allJobs,
    failed,
    byInstance,
    mip,
    orphan,
    missing,
    tooManyThreads,
    sweepsWithActive,
    latestActive,
  }
})

describe("opt server", () => {
  effectTest(
    "serves the UI, runs submitted jobs and reports them through the read API",
    function* () {
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const dir = yield* fs.makeTempDirectoryScoped({ prefix: "opt-server-test-" })
      const dbPath = path.join(dir, "opt.db")
      yield* seedOrphan(dbPath)
      const baseUrl = yield* startServer(dbPath)
      const result = yield* exercise(baseUrl, dbPath).pipe(Effect.provide(OptClient.layer(baseUrl)))

      expect(result.page.status).toBe(200)
      expect(result.page.text).toContain('<div id="app">')
      expect(result.bundle.status).toBe(200)
      expect(result.bundle.text.length).toBeGreaterThan(1000)
      expect(result.deepLink.text).toContain('<div id="app">')

      expect(result.jobsWithoutScope.status).toBe(400)
      expect(result.sweepScopeWithoutId.status).toBe(400)

      expect(result.latestWithoutSweeps.sweep).toEqual(Option.none())
      expect(result.latestWithoutSweeps.jobs).toEqual([])
      expect(result.latestWithoutSweeps.counts).toEqual({
        queued: 0,
        running: 0,
        done: 0,
        failed: 0,
        cancelled: 0,
      })

      expect(result.submitted.refs).toEqual(["e2e/mip", "e2e/lp", "e2e/missing"])
      const byRef = new Map(Array.map(result.jobs, (job) => [job.ref, job]))
      const mipRow = byRef.get("e2e/mip")
      expect(mipRow?.status).toBe("done")
      expect(mipRow?.solveStatus).toEqual(Option.some("optimal"))
      expect(valueOf(mipRow?.objectiveValue)).toBeCloseTo(-7)
      expect(byRef.get("e2e/lp")?.status).toBe("done")
      expect(byRef.get("e2e/missing")?.status).toBe("failed")
      expect(valueOf(byRef.get("e2e/missing")?.error)).toBeString()

      expect(result.mip.instance).toEqual(Option.some("toy-mip"))
      expect(result.mip.threads).toEqual(Option.some(1))
      expect(result.mip.timeLimitSec).toEqual(Option.some(5))
      expect(result.mip.jobTimeLimitSec).toEqual(Option.some(10))
      expect(result.mip.relax).toEqual(Option.some(true))
      expect(result.mip.mipRelGap).toEqual(Option.none())

      expect(Array.map(result.sweeps, (sweep) => sweep.sweepId)).toEqual(["e2e-2", "e2e"])
      const e2eSweep = result.sweeps[1]
      expect(e2eSweep?.counts).toEqual({ queued: 0, running: 0, done: 2, failed: 1, cancelled: 0 })
      expect(e2eSweep?.active).toBe(0)
      expect(e2eSweep?.label).toBe("e2e")
      expect(e2eSweep?.finishedAt).toEqual(e2eSweep?.completedAt)
      expect(valueOf(e2eSweep?.finishedAt)).toBeString()

      expect(Option.getOrThrow(result.latestDefault.sweep).sweepId).toBe("e2e-2")
      expect(result.latestDefault.counts).toEqual({
        queued: 0,
        running: 0,
        done: 3,
        failed: 1,
        cancelled: 0,
      })
      // The two solved MIPs close their gap; the relaxed and failed jobs have none.
      const [gap, runtime] = result.latestHistograms
      expect(gap?.id).toBe("mipGap")
      expect(gap?.bins).toEqual([
        { label: "0%", count: 2 },
        { label: "≤ 1%", count: 0 },
        { label: "1–10%", count: 0 },
        { label: "10–100%", count: 0 },
        { label: "> 100%", count: 0 },
      ])
      // Every finished solve has a runtime; the toy models solve well within a second.
      expect(runtime?.id).toBe("runtimeSec")
      expect(Array.map(runtime?.bins ?? [], (bin) => bin.count)).toEqual([3, 0, 0, 0, 0])
      expect(
        Array.flatMap(result.histogramsWithoutSweeps, (histogram) => Array.map(histogram.bins, (bin) => bin.count)),
      ).toEqual(Array.replicate(0, 10))
      // Sweeps come in alphabetical order of name; one without jobs is left out.
      const [objective, optimal] = result.comparisons
      expect(objective?.title).toBe("Objective by sweep")
      expect(objective?.format).toBe("number")
      expect(Array.map(objective?.sweeps ?? [], (sweep) => sweep.sweepId)).toEqual(["e2e", "e2e-2"])
      // Jobs submitted without a declared sweep are named by their sweep id.
      expect(Array.map(objective?.sweeps ?? [], (sweep) => sweep.name)).toEqual(["e2e", "e2e-2"])
      // The failed job has no objective, so it is counted as missing rather than averaged.
      const latestObjectives = Array.getSomes(Array.map(result.latestDefault.jobs, (job) => job.objectiveValue))
      const latestObjective = objective?.sweeps[1]
      expect(latestObjective?.counted).toBe(3)
      expect(latestObjective?.missing).toBe(1)
      expect(valueOf(latestObjective?.mean)).toBeCloseTo(Number.sumAll(latestObjectives) / 3)
      const [lowest = NaN, middle = NaN, highest = NaN] = Array.sort(
        latestObjectives,
        Order.Number,
      )
      expect(valueOf(latestObjective?.median)).toBeCloseTo(middle)
      // Percentiles interpolate between the closest of the three values.
      expect(valueOf(latestObjective?.p10)).toBeCloseTo(lowest + (middle - lowest) * 0.2)
      expect(valueOf(latestObjective?.p25)).toBeCloseTo(lowest + (middle - lowest) * 0.5)
      expect(valueOf(latestObjective?.p75)).toBeCloseTo(middle + (highest - middle) * 0.5)
      expect(valueOf(latestObjective?.p90)).toBeCloseTo(middle + (highest - middle) * 0.8)
      // Negative objectives have no geometric mean.
      expect(latestObjective?.shiftedGeometricMean).toEqual(Option.none())
      // The shifted log scale, log(1 + v), needs every drawn value above -1; rates always are.
      expect(objective?.shiftedLogScalable).toBe(Array.every(latestObjectives, (value) => value > -1))
      expect(optimal?.shiftedLogScalable).toBe(true)
      // Yes/no metrics average to a rate.
      expect(optimal?.format).toBe("rate")
      expect(Array.map(optimal?.sweeps ?? [], (sweep) => [sweep.counted, sweep.missing])).toEqual([
        [2, 1],
        [3, 1],
      ])
      const latestOptimalRate =
        Array.filter(result.latestDefault.jobs, (job) => Option.contains(job.optimal, true)).length / 3
      expect(valueOf(optimal?.sweeps[1]?.mean)).toBeCloseTo(latestOptimalRate)
      // Ordered sweeps come first, by order; an unordered one after them.
      expect(Array.map(result.orderedComparisons[0]?.sweeps ?? [], (sweep) => sweep.sweepId)).toEqual([
        "e2e-2",
        "e2e",
      ])
      expect(result.comparisonsWithoutSweeps).toEqual([
        { metric: "runtimeSec", title: "Runtime by sweep", format: "seconds", sweeps: [], shiftedLogScalable: true },
      ])
      expect(result.oneSweepComparison.status).toBe(200)
      const [oneSweep] = yield* decodeComparisons(result.oneSweepComparison.text)
      expect(oneSweep?.sweeps[0]?.sweepId).toBe("e2e")

      expect(refsOf(result.latestDefault.jobs)).toEqual([
        "e2e-2/missing",
        "e2e-2/mip-relaxed",
        "e2e-2/mip-b",
        "e2e-2/mip-a",
      ])
      expect(refsOf(result.latestIdAsc.jobs)).toEqual([
        "e2e-2/mip-a",
        "e2e-2/mip-b",
        "e2e-2/mip-relaxed",
        "e2e-2/missing",
      ])
      // Nulls stay last regardless of direction; equal objectiveValues tie-break by id DESC.
      expect(refsOf(result.latestObjAsc.jobs)).toEqual([
        "e2e-2/mip-relaxed",
        "e2e-2/mip-b",
        "e2e-2/mip-a",
        "e2e-2/missing",
      ])
      expect(refsOf(result.latestObjDesc.jobs)).toEqual([
        "e2e-2/mip-b",
        "e2e-2/mip-a",
        "e2e-2/mip-relaxed",
        "e2e-2/missing",
      ])
      expect(refsOf(result.latestFailed.jobs)).toEqual(["e2e-2/missing"])
      expect(Option.getOrThrow(result.latestFailed.sweep).sweepId).toBe("e2e-2")
      expect(result.latestFailed.counts).toEqual({
        queued: 0,
        running: 0,
        done: 3,
        failed: 1,
        cancelled: 0,
      })

      expect(result.allJobs.sweep).toEqual(Option.none())
      expect(result.allJobs.counts).toEqual({ queued: 0, running: 0, done: 5, failed: 2, cancelled: 1 })

      expect(result.health.maxCores).toBe(2)
      expect(result.health.counts.cancelled).toBe(1)

      expect(refsOf(result.failed.jobs)).toEqual(["e2e-2/missing", "e2e/missing"])
      expect(refsOf(result.byInstance.jobs)).toEqual(["e2e/lp"])
      expect(result.orphan.status).toBe("cancelled")
      expect(result.missing._tag).toBe("JobNotFoundError")
      expect(result.tooManyThreads._tag).toBe("InvalidJobThreadsError")

      const activeSweep = result.sweepsWithActive[0]
      expect(activeSweep?.sweepId).toBe("active-sweep")
      expect(activeSweep?.active).toBe(1)
      expect(activeSweep?.finishedAt).toEqual(Option.none())
      expect(activeSweep?.label).toBe("active-sweep (1 active)")
      expect(result.latestActive.sweep).toEqual(Option.fromUndefinedOr(activeSweep))
    },
    30_000,
  )
})
