import { describe, expect } from "bun:test"
import {
  Array,
  Context,
  Duration,
  Effect,
  FileSystem,
  Layer,
  Option,
  Order,
  Path,
  pipe,
  Record,
  Schedule,
  Schema,
  String,
} from "effect"
import { Digest } from "effect/crypto"
import { HttpServer } from "effect/http"

import { type DecodedParameters, OptClient, Parameters, type SweepDefinition, defineSweep } from "#shared"
import { SweepFileLoader } from "../src/adapters/sweep-file.ts"
import {
  formatSweepApply,
  formatSweepPlan,
  formatSweepPrune,
  runSweepApply,
  runSweepPlan,
  runSweepPrune,
} from "../src/cli/sweep.ts"
import { makeDbLayer, recordJobCancelled, recordJobStarted } from "../src/db/index.ts"
import { Paths } from "../src/paths.ts"
import { serverLayer } from "../src/server/server.ts"
import { nowIso } from "../src/time.ts"
import { type InputHashFields, computeInputHash } from "../src/sweeps/index.ts"
import { effectTest } from "./run.ts"
import { sharedSweepModulePath, toyLpPath, toyMipPath } from "./paths.ts"


const startServer = Effect.fn("tests.sweeps.startServer")(function* (dbPath: string) {
  const context = yield* Layer.build(serverLayer({ port: 0, dbPath, maxCores: 2 }))
  return HttpServer.formatAddress(Context.get(context, HttpServer.HttpServer).address)
})

const waitForSweepSettled = Effect.fn("tests.sweeps.waitForSweepSettled")(function* (
  sweepId: string,
  expectedRows: number,
) {
  const client = yield* OptClient
  return yield* client.jobs.listJobs({ query: { scope: "sweep", sweepId } }).pipe(
    Effect.repeat({
      schedule: Schedule.spaced(Duration.millis(100)),
      until: ({ jobs }) =>
        jobs.length === expectedRows && Array.every(jobs, (job) => job.status !== "queued" && job.status !== "running"),
    }),
    Effect.timeoutOrElse({
      duration: Duration.seconds(15),
      orElse: () => Effect.die(new Error(`Timed out waiting for sweep ${sweepId}`)),
    }),
  )
})

const cancelJobInDb = (dbPath: string, ref: string) =>
  nowIso.pipe(
    Effect.flatMap((now) => recordJobCancelled(ref, now)),
    Effect.provide(makeDbLayer(dbPath)),
  )

const startJobInDb = (dbPath: string, ref: string) =>
  nowIso.pipe(
    Effect.flatMap((now) => recordJobStarted(ref, now)),
    Effect.provide(makeDbLayer(dbPath)),
  )

// Quotes a path as a string literal of the generated sweep file.
const toJson = Schema.encodeSync(Schema.fromJsonString(Schema.String))

const renderSweepFile = (pathService: Path.Path, sweepDir: string): string => {
  const relMip = pathService.relative(sweepDir, toyMipPath)
  const relLp = pathService.relative(sweepDir, toyLpPath)
  return Array.join(
    [
      `import { defineSweep } from ${toJson(sharedSweepModulePath)}`,
      "",
      "export default [",
      "  defineSweep({",
      '    id: "cli-toy",',
      '    name: "CLI toy sweep",',
      `    models: [{ path: ${toJson(relMip)} }, { path: ${toJson(relLp)} }],`,
      "    parameters: { threads: 1, relax: false },",
      "  }),",
      "  defineSweep({",
      '    id: "cli-other",',
      '    name: "Other CLI sweep",',
      `    models: [{ path: ${toJson(relMip)} }],`,
      "    parameters: { relax: true },",
      "  }),",
      "]",
      "",
    ],
    "\n",
  )
}

const baseParameters = Schema.decodeSync(Parameters)({ threads: 1, relax: false, jobTimeLimitSec: 10 })

const baseHashFields: InputHashFields = {
  modelSha256: String.repeat("a", 64),
  parameters: baseParameters,
  highsVersion: "1.16.0",
  sourceInputHashes: [],
}

const withParameters = (parameters: Partial<DecodedParameters>): InputHashFields => ({
  ...baseHashFields,
  parameters: { ...baseParameters, ...parameters },
})

const hashOf = (input: InputHashFields) => computeInputHash(input).pipe(Effect.provide(Digest.layerWebCrypto))

describe("declarative sweep input hashes", () => {
  effectTest("produces stable SHA-256 hashes that change when any hashed field changes", function* () {
    const k1 = yield* hashOf(baseHashFields)
    const k2 = yield* hashOf({ ...baseHashFields })
    expect(k1).toBe(k2)
    expect(k1).toMatch(/^[0-9a-f]{64}$/u)

    const variants: ReadonlyArray<InputHashFields> = [
      { ...baseHashFields, modelSha256: String.repeat("b", 64) },
      { ...baseHashFields, highsVersion: "1.17.0" },
      withParameters({ jobTimeLimitSec: 20 }),
      withParameters({ threads: 2 }),
      withParameters({ relax: true }),
      withParameters({ timeLimitSec: 5 }),
      withParameters({ mipRelGap: 0 }),
      withParameters({ mipRelGap: 0.01 }),
      withParameters({ writeSolution: false }),
      withParameters({ version: "v1" }),
      withParameters({ version: "v2" }),
      { ...baseHashFields, sourceInputHashes: [["lp", String.repeat("c", 64)]] },
      { ...baseHashFields, sourceInputHashes: [["lp", String.repeat("d", 64)]] },
      { ...baseHashFields, sourceInputHashes: [["incumbent", String.repeat("c", 64)]] },
      { ...baseHashFields, sourceInputHashes: [["lp", String.repeat("c", 64)], ["incumbent", String.repeat("d", 64)]] },
    ]

    const keys = yield* Effect.forEach(variants, hashOf, { concurrency: 1 })
    const allKeys = new Set([k1, ...keys])
    expect(allKeys.size).toBe(1 + variants.length)
  })

  // Pinned from before parameters were declared in one table: an edit to how the hash is built,
  // or a new parameter, must not orphan every job already in the database.
  effectTest("keeps the hashes of existing jobs", function* () {
    expect(yield* hashOf(baseHashFields)).toBe(
      "d3d1d55485326da33d9e07636747c2e1814ff325d06fdaa3a78247243c9fdd38",
    )
    expect(
      yield* hashOf(
        withParameters({
          threads: 2,
          relax: true,
          timeLimitSec: 5,
          mipRelGap: 0.01,
          jobTimeLimitSec: 20,
        }),
      ),
    ).toBe("3985511699777fa4f02e75f93faa0d3d48ffa75e673840ee33fc034a1d588e8c")
  })
})

describe("declarative sweeps API and CLI", () => {
  effectTest(
    "plans, applies, hashes models by content, detects orphans, reruns cancelled jobs in place, handles bad model files, renames, validates, deduplicates concurrent applies, and works through the CLI",
    function* () {
      const initialSweep: SweepDefinition = defineSweep({
        id: "toy-grid",
        name: "Toy grid v1",
        models: [
          { path: "tests/toy-mip.mps", resolvedPath: toyMipPath },
          { path: "tests/toy-lp.mps", resolvedPath: toyLpPath },
        ],
        parameters: [{ relax: false }, { relax: true }],
      })

      const editedSweep: SweepDefinition = defineSweep({
        ...initialSweep,
        parameters: [
          { relax: false, timeLimitSec: 5 },
          { relax: true, timeLimitSec: 5 },
        ],
      })

      const renamedSweep: SweepDefinition = defineSweep({
        ...editedSweep,
        name: "Toy grid renamed",
      })

      const concurrentSweep: SweepDefinition = defineSweep({
        id: "concurrent-sweep",
        name: "Concurrent apply",
        models: [
          { path: "tests/toy-mip.mps", resolvedPath: toyMipPath },
          { path: "tests/toy-lp.mps", resolvedPath: toyLpPath },
        ],
        parameters: { threads: 1 },
      })

      const fs = yield* FileSystem.FileSystem
      const pathService = yield* Path.Path
      const dir = yield* fs.makeTempDirectoryScoped({ prefix: "opt-sweeps-test-" })
      const dbPath = pathService.join(dir, "opt.db")
      const baseUrl = yield* startServer(dbPath)

      const httpFlow = Effect.gen(function* () {
        const client = yield* OptClient

        // 1. Plan on an empty database: every job missing.
        const planEmpty = yield* client.sweeps.plan({ payload: { sweeps: [initialSweep] } })

        // 2. Apply, wait, plan: nothing missing, counts match.
        const applyInitial = yield* client.sweeps.apply({
          payload: { sweeps: [initialSweep] },
        })
        const initialList = yield* waitForSweepSettled("toy-grid", 4)
        const planAfterApply = yield* client.sweeps.plan({
          payload: { sweeps: [initialSweep] },
        })
        const sweepsAfterInitial = yield* client.jobs.listSweeps()

        // The same bytes at another path keep their input hashes: nothing to rerun.
        const movedMip = pathService.join(dir, "moved-mip.mps")
        const movedLp = pathService.join(dir, "moved-lp.mps")
        yield* fs.copyFile(toyMipPath, movedMip)
        yield* fs.copyFile(toyLpPath, movedLp)
        const planMoved = yield* client.sweeps.plan({
          payload: {
            sweeps: [defineSweep({ ...initialSweep, models: [{ path: movedMip }, { path: movedLp }] })],
          },
        })
        // New bytes at the same path are a new job.
        yield* fs.writeFileString(movedLp, `* edited\n${yield* fs.readFileString(toyLpPath)}`)
        const planEditedFile = yield* client.sweeps.plan({
          payload: {
            sweeps: [defineSweep({ ...initialSweep, models: [{ path: movedMip }, { path: movedLp }] })],
          },
        })

        // 3. Change an option: new jobs missing, old jobs orphaned and still in DB.
        const planEdited = yield* client.sweeps.plan({ payload: { sweeps: [editedSweep] } })
        yield* client.sweeps.apply({ payload: { sweeps: [editedSweep] } })
        const editedList = yield* waitForSweepSettled("toy-grid", 8)
        const planAfterEdited = yield* client.sweeps.plan({
          payload: { sweeps: [editedSweep] },
        })

        // 4. Cancelled job comes back as missing and apply reruns it in place.
        const targetRef = `${editedSweep.id}/${planEdited[0]?.missingJobs[0]?.inputHash ?? ""}`
        const beforeCancel = yield* client.jobs.getJob({ query: { ref: targetRef } })
        yield* cancelJobInDb(dbPath, targetRef)
        const planAfterCancel = yield* client.sweeps.plan({
          payload: { sweeps: [editedSweep] },
        })
        const applyAfterCancel = yield* client.sweeps.apply({
          payload: { sweeps: [editedSweep] },
        })
        yield* waitForSweepSettled("toy-grid", 8)
        const afterRerun = yield* client.jobs.getJob({ query: { ref: targetRef } })
        const planAfterRerun = yield* client.sweeps.plan({
          payload: { sweeps: [editedSweep] },
        })

        // 5. A model file the solver rejects fails in the worker and counts as failed, not missing.
        const brokenModel = pathService.join(dir, "broken.mps")
        yield* fs.writeFileString(brokenModel, "not an mps file\n")
        const missingFileSweep = defineSweep({
          id: "missing-file-sweep",
          name: "Broken model file",
          models: [{ path: brokenModel }],
          parameters: { threads: 1 },
        })
        const applyMissingFile = yield* client.sweeps.apply({
          payload: { sweeps: [missingFileSweep] },
        })
        yield* waitForSweepSettled("missing-file-sweep", 1)
        const planMissingFile = yield* client.sweeps.plan({
          payload: { sweeps: [missingFileSweep] },
        })

        // 6. Renaming a sweep keeps its id and results, and /api/sweeps shows the new name.
        const applyRename = yield* client.sweeps.apply({
          payload: { sweeps: [renamedSweep] },
        })
        const sweepsAfterRename = yield* client.jobs.listSweeps()

        // Validation errors fail the whole request before anything is submitted.
        const badLimitError = yield* Effect.flip(
          client.sweeps.apply({
            payload: {
              sweeps: [
                defineSweep({
                  id: "should-not-submit",
                  name: "Valid first sweep",
                  models: [{ path: toyMipPath }],
                  parameters: { threads: 1 },
                }),
                defineSweep({
                  id: "bad-limit",
                  name: "Bad limit",
                  models: [{ path: toyMipPath }],
                  parameters: { timeLimitSec: 20, jobTimeLimitSec: 10 },
                }),
              ],
            },
          }),
        )
        const badLimitSideEffect = yield* client.jobs.listJobs({
          query: { scope: "sweep", sweepId: "should-not-submit" },
        })
        const duplicateIdError = yield* Effect.flip(
          client.sweeps.plan({ payload: { sweeps: [initialSweep, initialSweep] } }),
        )
        const tooManyThreadsError = yield* Effect.flip(
          client.sweeps.plan({
            payload: {
              sweeps: [
                defineSweep({
                  id: "too-many-threads",
                  name: "Too many threads",
                  models: [{ path: toyMipPath }],
                  parameters: { threads: 8 },
                }),
              ],
            },
          }),
        )
        const missingModelError = yield* Effect.flip(
          client.sweeps.plan({
            payload: {
              sweeps: [
                defineSweep({
                  id: "missing-model",
                  name: "Missing model",
                  models: [{ path: "/no/such/declarative-model.mps" }],
                }),
              ],
            },
          }),
        )
        const unknownMiplibError = yield* Effect.flip(
          client.sweeps.plan({
            payload: {
              sweeps: [
                defineSweep({
                  id: "unknown-miplib",
                  name: "Unknown MIPLIB",
                  models: [{ miplib: "definitely-not-a-miplib-instance" }],
                  parameters: { threads: 1 },
                }),
              ],
            },
          }),
        )

        // Concurrent apply of the same sweep must not double-submit.
        const [concurrentA, concurrentB] = yield* Effect.all(
          [
            client.sweeps.apply({ payload: { sweeps: [concurrentSweep] } }),
            client.sweeps.apply({ payload: { sweeps: [concurrentSweep] } }),
          ],
          { concurrency: "unbounded" },
        )
        const concurrentJobs = yield* waitForSweepSettled("concurrent-sweep", 2)

        return {
          planEmpty,
          applyInitial,
          initialList,
          planAfterApply,
          sweepsAfterInitial,
          planMoved,
          planEditedFile,
          planEdited,
          editedList,
          planAfterEdited,
          beforeCancel,
          planAfterCancel,
          applyAfterCancel,
          afterRerun,
          planAfterRerun,
          applyMissingFile,
          planMissingFile,
          applyRename,
          sweepsAfterRename,
          badLimitError,
          badLimitSideEffect,
          duplicateIdError,
          tooManyThreadsError,
          missingModelError,
          unknownMiplibError,
          concurrentA,
          concurrentB,
          concurrentJobs,
        }
      }).pipe(Effect.provide(OptClient.layer(baseUrl)))

      const h = yield* httpFlow

      // CLI command handlers end-to-end against the running server.
      const sweepFilePath = pathService.join(dir, "opt.sweeps.ts")
      yield* fs.writeFileString(sweepFilePath, renderSweepFile(pathService, dir))

      const c = yield* Effect.gen(function* () {
        const planBefore = yield* runSweepPlan({
          id: Option.some("cli-toy"),
          file: sweepFilePath,
          verbose: false,
        })
        const unknownSweepError = yield* Effect.flip(
          runSweepPlan({ id: Option.some("does-not-exist"), file: sweepFilePath, verbose: false }),
        )
        const applied = yield* runSweepApply({
          id: Option.some("cli-toy"),
          file: sweepFilePath,
        })
        yield* waitForSweepSettled("cli-toy", 2)
        const planAfter = yield* runSweepPlan({
          id: Option.some("cli-toy"),
          file: sweepFilePath,
          verbose: false,
        })
        const planAll = yield* runSweepPlan({
          id: Option.none(),
          file: sweepFilePath,
          verbose: false,
        })

        // Prune drops every sweep job the file does not declare, and keeps the declared ones.
        const pruneDryRun = yield* runSweepPrune({ file: sweepFilePath, yes: false })
        const sweepsAfterDryRun = yield* OptClient.use((client) => client.jobs.listSweeps())
        const orphanRef = (yield* waitForSweepSettled("toy-grid", 8)).jobs[0]?.ref ?? ""
        yield* startJobInDb(dbPath, orphanRef)
        const dryRunWhileActive = yield* runSweepPrune({ file: sweepFilePath, yes: false })
        const pruneWhileActive = yield* Effect.flip(runSweepPrune({ file: sweepFilePath, yes: true }))
        yield* cancelJobInDb(dbPath, orphanRef)
        const pruned = yield* runSweepPrune({ file: sweepFilePath, yes: true })
        const sweepsAfterPrune = yield* OptClient.use((client) => client.jobs.listSweeps())
        const planAfterPrune = yield* runSweepPlan({
          id: Option.some("cli-toy"),
          file: sweepFilePath,
          verbose: false,
        })
        return {
          planBefore,
          unknownSweepError,
          applied,
          planAfter,
          planAll,
          pruneDryRun,
          sweepsAfterDryRun,
          pruneWhileActive,
          dryRunWhileActive,
          pruned,
          sweepsAfterPrune,
          planAfterPrune,
        }
      }).pipe(Effect.provide(Layer.merge(SweepFileLoader.layer, OptClient.layer(baseUrl))))


      // 1. Empty DB plan
      expect(h.planEmpty).toHaveLength(1)
      expect(h.planEmpty[0]?.total).toBe(4)
      expect(h.planEmpty[0]?.missing).toBe(4)
      expect(h.planEmpty[0]?.done).toBe(0)
      expect(h.planEmpty[0]?.failed).toBe(0)
      expect(h.planEmpty[0]?.inProgress).toBe(0)
      expect(h.planEmpty[0]?.orphaned).toBe(0)
      expect(Array.map(h.planEmpty[0]?.missingJobs ?? [], (job) => job.model)).toEqual([
        "tests/toy-mip.mps",
        "tests/toy-mip.mps",
        "tests/toy-lp.mps",
        "tests/toy-lp.mps",
      ])

      // 2. Apply, wait, plan
      expect(h.applyInitial[0]?.missing).toBe(4)
      expect(h.initialList.jobs).toHaveLength(4)
      expect(Array.every(h.initialList.jobs, (job) => job.status === "done")).toBe(true)
      expect(
        pipe(
          h.initialList.jobs,
          Array.map((job) => Option.getOrElse(job.instance, () => "")),
          Array.sort(Order.String),
        ),
      ).toEqual([
        "toy-lp",
        "toy-lp",
        "toy-mip",
        "toy-mip",
      ])
      expect(h.planAfterApply[0]).toMatchObject({
        sweepId: "toy-grid",
        name: "Toy grid v1",
        total: 4,
        done: 4,
        failed: 0,
        inProgress: 0,
        missing: 0,
        orphaned: 0,
        missingJobs: [],
        orphanedRefs: [],
      })
      const toySummaryInitial = Option.getOrUndefined(Array.findFirst(h.sweepsAfterInitial, (sweep) => sweep.sweepId === "toy-grid"))
      expect(toySummaryInitial?.name).toBe("Toy grid v1")
      expect(toySummaryInitial?.label).toBe("Toy grid v1")

      // 3. Edited options produce missing new jobs and keep old jobs as orphans
      expect(h.planEdited[0]).toMatchObject({
        total: 4,
        done: 0,
        missing: 4,
        orphaned: 4,
      })
      expect(h.planEdited[0]?.orphanedRefs).toHaveLength(4)
      expect(h.editedList.jobs).toHaveLength(8)
      expect(h.planAfterEdited[0]).toMatchObject({
        total: 4,
        done: 4,
        missing: 0,
        orphaned: 4,
      })

      // 4. Cancelled job comes back as missing and is reset in place (same row id)
      expect(h.planAfterCancel[0]).toMatchObject({
        total: 4,
        done: 3,
        missing: 1,
        orphaned: 4,
      })
      expect(h.applyAfterCancel[0]?.missing).toBe(1)
      expect(h.afterRerun.id).toBe(h.beforeCancel.id)
      expect(h.afterRerun.status).toBe("done")
      expect(h.afterRerun.error).toEqual(Option.none())
      expect(h.planAfterRerun[0]).toMatchObject({
        total: 4,
        done: 4,
        missing: 0,
        orphaned: 4,
      })

      // 5. Missing model path fails in worker and counts as failed, not missing
      expect(h.applyMissingFile[0]?.missing).toBe(1)
      expect(h.planMissingFile[0]).toMatchObject({
        total: 1,
        done: 0,
        failed: 1,
        inProgress: 0,
        missing: 0,
        orphaned: 0,
      })

      // 6. Renaming keeps id and results, updates /api/sweeps name and label
      expect(h.applyRename[0]?.missing).toBe(0)
      expect(h.applyRename[0]?.name).toBe("Toy grid renamed")
      const toySummaryRenamed = Option.getOrUndefined(Array.findFirst(h.sweepsAfterRename, (sweep) => sweep.sweepId === "toy-grid"))
      expect(toySummaryRenamed?.name).toBe("Toy grid renamed")
      expect(toySummaryRenamed?.label).toBe("Toy grid renamed")
      expect(toySummaryRenamed?.total).toBe(8)

      // Validation errors fail the whole request before submitting anything
      expect(h.badLimitError._tag).toBe("InvalidSweepDefinitionError")
      expect(h.badLimitSideEffect.jobs).toHaveLength(0)
      expect(h.duplicateIdError._tag).toBe("DuplicateSweepIdError")
      expect(h.tooManyThreadsError._tag).toBe("InvalidJobThreadsError")
      expect(h.missingModelError._tag).toBe("ModelFileNotFoundError")
      expect(h.planMoved[0]).toMatchObject({ total: 4, done: 4, missing: 0, orphaned: 0 })
      expect(h.planEditedFile[0]).toMatchObject({ total: 4, done: 2, missing: 2, orphaned: 2 })
      const paths = yield* Paths
      if (yield* fs.exists(paths.miplibInstancesDir)) {
        expect(h.unknownMiplibError._tag).toBe("UnknownMiplibInstanceError")
      } else {
        expect(h.unknownMiplibError._tag).toBe("MiplibNotSetupError")
      }

      // Concurrent apply does not double-submit
      const submittedSum = (h.concurrentA[0]?.missing ?? 0) + (h.concurrentB[0]?.missing ?? 0)
      expect(submittedSum).toBe(2)
      expect(h.concurrentJobs.jobs).toHaveLength(2)

      // CLI handlers end-to-end
      expect(c.planBefore).toHaveLength(1)
      expect(c.planBefore[0]?.missing).toBe(2)
      expect(c.planBefore[0]?.missingJobs[0]?.model).toBe(pathService.relative(dir, toyMipPath))
      expect(c.unknownSweepError._tag).toBe("SweepNotFoundError")
      expect(c.applied[0]?.missing).toBe(2)
      expect(c.planAfter[0]).toMatchObject({ total: 2, done: 2, missing: 0, orphaned: 0 })
      expect(Array.map(c.planAll, (plan) => plan.sweepId)).toEqual(["cli-toy", "cli-other"])
      expect(c.planAll[1]?.missing).toBe(1)

      const prunedCounts = { "toy-grid": 8, "missing-file-sweep": 1, "concurrent-sweep": 2 }
      const countPruned = (jobs: ReadonlyArray<{ readonly sweepId: string }>) =>
        Record.fromEntries(
          Array.map(Record.keys(prunedCounts), (id) => [id, Array.filter(jobs, (job) => job.sweepId === id).length]),
        )
      expect(c.pruneDryRun.dryRun).toBe(true)
      expect(countPruned(c.pruneDryRun.pruned)).toEqual(prunedCounts)
      expect(
        pipe(
          c.sweepsAfterDryRun,
          Array.map((sweep) => sweep.sweepId),
          Array.sort(Order.String),
        ),
      ).toEqual(Array.sort(["cli-toy", ...Record.keys(prunedCounts)], Order.String))
      expect(c.pruned.dryRun).toBe(false)
      expect(c.pruned.pruned).toHaveLength(11)
      expect(c.pruneWhileActive._tag).toBe("JobsActiveError")
      expect(c.dryRunWhileActive.pruned).toHaveLength(11)
      expect(Array.map(c.sweepsAfterPrune, (sweep) => sweep.sweepId)).toEqual(["cli-toy"])
      expect(c.planAfterPrune[0]).toMatchObject({ total: 2, done: 2, missing: 0, orphaned: 0 })
      expect(formatSweepPrune(c.pruneDryRun)).toContain(
        "would prune 11 orphaned jobs (dry run; add --yes to delete them)",
      )
      expect(formatSweepPrune(c.pruned)).toContain("    - toy-grid: 8")

      const firstPlan = c.planBefore[0]
      const firstApplied = c.applied[0]
      expect(firstPlan).toBeDefined()
      expect(firstApplied).toBeDefined()
      if (firstPlan !== undefined && firstApplied !== undefined) {
        const formattedPlan = formatSweepPlan(firstPlan, false)
        expect(formattedPlan).toContain("cli-toy — CLI toy sweep")
        expect(formattedPlan).toContain("missing: 2")
        expect(formattedPlan).not.toContain("missing (2):")
        expect(formatSweepPlan(firstPlan, true)).toContain("missing (2):")
        expect(formatSweepApply(firstApplied)).toContain("submitted: 2")
      }
    },
    20_000,
  )
})
