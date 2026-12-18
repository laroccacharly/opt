import { BunServices } from "@effect/platform-bun"
import { describe, expect } from "bun:test"
import { Array, Duration, Effect, FileSystem, Layer, Option, Path, Schedule } from "effect"
import { SqlClient } from "effect/sql"

import {
  getJobByRef,
  listJobs,
  listJobsBySweepId,
  makeDbLayer,
  memoryDbLayer,
} from "../src/db/index.ts"
import type { Job, JobRequest } from "#shared/job"
import { WorkerPool, runAllJobs, submitJob } from "../src/worker/index.ts"
import { effectTest } from "./run.ts"
import { fakeWorkerPath, toyMipPath } from "./paths.ts"

const fakeWorker = { command: process.execPath, args: [fakeWorkerPath] }

interface ToyMipSpec {
  readonly ref: string
  readonly objective: number
  readonly costX?: number
  readonly upperX?: number
  readonly rhs?: number
  readonly relax?: boolean
}

const renderToyMip = (spec: ToyMipSpec): string => {
  const costX = (spec.costX ?? -3).toFixed(1)
  const upperX = (spec.upperX ?? 2).toFixed(1)
  const rhs = (spec.rhs ?? 5).toFixed(1)
  return Array.join(
    [
      "NAME          TOYMIP",
      "ROWS",
      " N  OBJ",
      " L  R1",
      "COLUMNS",
      "    MARK0000  'MARKER'                 'INTORG'",
      `    X         OBJ       ${costX}`,
      "    X         R1         2.0",
      "    Y         OBJ       -2.0",
      "    Y         R1         2.0",
      "    MARK0001  'MARKER'                 'INTEND'",
      "RHS",
      `    RHS1      R1         ${rhs}`,
      "BOUNDS",
      ` UP BND1      X          ${upperX}`,
      " UP BND1      Y          2.0",
      "ENDATA",
      "",
    ],
    "\n",
  )
}

// The path tells the fake worker how to misbehave.
const fakeJob = (ref: string, behavior: string, jobTimeLimitSec = 10): JobRequest => ({
  ref,
  path: behavior,
  parameters: { jobTimeLimitSec },
})

const expectFailedRow = (
  rowByRef: ReadonlyMap<string, Job>,
  ref: string,
  expectedErrorFragments: ReadonlyArray<string>,
) => {
  const row = rowByRef.get(ref)
  if (row === undefined) {
    throw new Error(`Expected row for ${ref}`)
  }
  expect(Option.isSome(row.startedAt)).toBe(true)
  expect(Option.isSome(row.completedAt)).toBe(true)
  expect(row.status).toBe("failed")
  expect(row.solveStatus).toEqual(Option.none())
  expect(row.hasSolution).toEqual(Option.none())
  expect(row.objectiveValue).toEqual(Option.none())
  expect(row.dualBound).toEqual(Option.none())
  expect(row.mipGap).toEqual(Option.none())
  expect(row.loadTimeSec).toEqual(Option.none())
  expect(row.runtimeSec).toEqual(Option.none())
  expect(row.mipNodeCount).toEqual(Option.none())
  const errorText = Option.getOrThrow(row.error)
  for (const fragment of expectedErrorFragments) {
    expect(errorText).toContain(fragment)
  }
}

const waitUntilStarted = (ref: string) =>
  getJobByRef(ref).pipe(
    Effect.repeat({
      schedule: Schedule.spaced(Duration.millis(10)),
      until: (row) => Option.isSome(row.startedAt),
    }),
    Effect.timeoutOrElse({
      duration: Duration.seconds(5),
      orElse: () => Effect.die(new Error(`Timed out waiting for job ${ref} to start`)),
    }),
  )

const dbLayer = memoryDbLayer.pipe(Layer.provideMerge(BunServices.layer))
const fakePoolLayer = WorkerPool.layer({ worker: fakeWorker })

describe("WorkerPool", () => {
  effectTest(
    "runs real solves, crashes, and a 3s timeout across 4 OS worker processes and persists outcomes to SQLite",
    function* () {
      // Root toy MIP: minimize -3x - 2y s.t. 2x + 2y <= 5, 0 <= x, y <= 2, x, y integer (opt = -6)
      const mutatedSpecs: ReadonlyArray<ToyMipSpec> = [
        { ref: "toy-rhs-7", rhs: 7, objective: -8 },
        { ref: "toy-cost-x-5", costX: -5, objective: -10 },
        { ref: "toy-upper-x-1", upperX: 1, objective: -5 },
      ]

      const expectedSolves: ReadonlyArray<{ readonly ref: string; readonly objective: number }> = [
        { ref: "toy-root", objective: -6 },
        ...mutatedSpecs,
        { ref: "toy-relaxed", objective: -7 },
      ]

      const fakeJobs = [
        fakeJob("crash-exit", "crash-exit"),
        fakeJob("crash-signal", "crash-signal"),
        fakeJob("timeout-hang", "hang", 3),
      ]

      const result = yield* Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        const path = yield* Path.Path
        const tempDir = yield* fs.makeTempDirectoryScoped({ prefix: "opt-worker-test-" })

        const mutatedJobs = yield* Effect.forEach(
          mutatedSpecs,
          (spec) =>
            Effect.gen(function* () {
              const filePath = path.join(tempDir, `${spec.ref}.mps`)
              yield* fs.writeFileString(filePath, renderToyMip(spec))
              return { path: filePath, ref: spec.ref }
            }),
          { concurrency: 1 },
        )

        const solveJobs: ReadonlyArray<JobRequest> = [
          { path: toyMipPath, ref: "toy-root" },
          ...mutatedJobs,
          { path: toyMipPath, ref: "toy-relaxed", parameters: { relax: true } },
        ]

        const [solveRefs, fakeRefs] = yield* Effect.all(
          [
            runAllJobs(solveJobs).pipe(Effect.provide(WorkerPool.Default)),
            runAllJobs(fakeJobs).pipe(Effect.provide(fakePoolLayer)),
          ],
          { concurrency: "unbounded" },
        )
        const refs = [...solveRefs, ...fakeRefs]
        const { jobs: allRows } = yield* listJobs({ scope: "all" })
        const byRef = yield* Effect.forEach(refs, ({ ref }) => getJobByRef(ref), { concurrency: 1 })
        return { refs, allRows, byRef }
      }).pipe(Effect.scoped, Effect.provide(dbLayer))

      expect(result.refs).toHaveLength(8)
      expect(result.allRows).toHaveLength(8)

      const rowByRef = new Map(Array.map(result.byRef, (row) => [row.ref, row]))

      for (const expected of expectedSolves) {
        const row = rowByRef.get(expected.ref)
        if (row === undefined) {
          throw new Error(`Expected row for ${expected.ref}`)
        }
        expect(row.error).toEqual(Option.none())
        expect(Option.getOrThrow(row.startedAt) <= Option.getOrThrow(row.completedAt)).toBe(true)
        expect(row.status).toBe("done")
        expect(row.solveStatus).toEqual(Option.some("optimal"))
        expect(row.hasSolution).toEqual(Option.some(true))
        expect(Option.getOrThrow(row.objectiveValue)).toBeCloseTo(expected.objective)
        expect(Option.getOrThrow(row.loadTimeSec)).toBeGreaterThanOrEqual(0)
        expect(Option.getOrThrow(row.runtimeSec)).toBeGreaterThanOrEqual(0)
        if (expected.ref === "toy-relaxed") {
          expect(row.dualBound).toEqual(Option.none())
          expect(row.mipGap).toEqual(Option.none())
          expect(row.mipNodeCount).toEqual(Option.none())
        } else {
          expect(Option.getOrThrow(row.dualBound)).toBeCloseTo(expected.objective)
          expect(Option.getOrThrow(row.mipGap)).toBeCloseTo(0)
          expect(Option.getOrThrow(row.mipNodeCount)).toBeGreaterThanOrEqual(0)
        }
      }

      expectFailedRow(rowByRef, "crash-exit", ["WorkerExitError", "simulated worker crash"])
      expectFailedRow(rowByRef, "crash-signal", ["PlatformError", "ChildProcess.exitCode"])
      expectFailedRow(rowByRef, "timeout-hang", ["WorkerTimeoutError", "3s"])
    },
    30_000,
  )

  effectTest(
    "persists solve metrics and indexed sweepId to a file-backed SQLite database via makeDbLayer",
    function* () {
      const result = yield* Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        const path = yield* Path.Path
        const tempDir = yield* fs.makeTempDirectoryScoped({ prefix: "opt-file-db-test-" })
        const dbPath = path.join(tempDir, "nested", "results.db")

        const filePoolLayer = WorkerPool.Default.pipe(
          Layer.provideMerge(makeDbLayer(dbPath)),
          Layer.provideMerge(BunServices.layer),
        )

        return yield* Effect.gen(function* () {
          yield* runAllJobs([
            { path: toyMipPath, ref: "sweep-a/toy", sweepId: "sweep-a" },
            {
              path: toyMipPath,
              ref: "sweep-b/toy",
              sweepId: "sweep-b",
              parameters: { relax: true, mipRelGap: 0.01 },
            },
          ])
          const sweepARows = yield* listJobsBySweepId("sweep-a")
          const sweepBRows = yield* listJobsBySweepId("sweep-b")
          return { sweepARows, sweepBRows }
        }).pipe(Effect.provide(filePoolLayer))
      }).pipe(Effect.scoped, Effect.provide(BunServices.layer))

      expect(result.sweepARows).toHaveLength(1)
      expect(result.sweepBRows).toHaveLength(1)

      const row = result.sweepARows[0]
      if (row === undefined) {
        throw new Error("Expected sweep-a row")
      }
      expect(row.sweepId).toEqual(Option.some("sweep-a"))
      expect(row.error).toEqual(Option.none())
      expect(row.status).toBe("done")
      expect(row.instance).toEqual(Option.some("toy-mip"))
      expect(row.threads).toEqual(Option.some(1))
      expect(row.relax).toEqual(Option.some(false))
      expect(row.mipRelGap).toEqual(Option.none())
      expect(row.solveStatus).toEqual(Option.some("optimal"))
      expect(row.hasSolution).toEqual(Option.some(true))
      expect(Option.getOrThrow(row.objectiveValue)).toBeCloseTo(-6)
      expect(Option.getOrThrow(row.dualBound)).toBeCloseTo(-6)
      expect(Option.getOrThrow(row.mipGap)).toBeCloseTo(0)
      expect(Option.getOrThrow(row.mipNodeCount)).toBeGreaterThanOrEqual(0)
      expect(Option.getOrThrow(row.loadTimeSec)).toBeGreaterThanOrEqual(0)
      expect(Option.getOrThrow(row.runtimeSec)).toBeGreaterThanOrEqual(0)

      const relaxedRow = result.sweepBRows[0]
      if (relaxedRow === undefined) {
        throw new Error("Expected sweep-b row")
      }
      expect(relaxedRow.sweepId).toEqual(Option.some("sweep-b"))
      expect(relaxedRow.relax).toEqual(Option.some(true))
      expect(relaxedRow.mipRelGap).toEqual(Option.some(0.01))
      expect(Option.isSome(relaxedRow.startedAt)).toBe(true)
      expect(Option.isSome(relaxedRow.completedAt)).toBe(true)
      expect(Option.getOrThrow(relaxedRow.objectiveValue)).toBeCloseTo(-7)
    },
  )

  effectTest("marks running and queued jobs cancelled when the pool closes", function* () {
    const result = yield* Effect.gen(function* () {
      yield* Effect.gen(function* () {
        yield* submitJob(fakeJob("running-cancel", "hang"))
        yield* submitJob(fakeJob("queued-cancel", "hang"))
        yield* waitUntilStarted("running-cancel")
      })
        .pipe(Effect.provide(WorkerPool.layer({ maxCores: 1, worker: fakeWorker })), Effect.scoped)

      const runningRow = yield* getJobByRef("running-cancel")
      const queuedRow = yield* getJobByRef("queued-cancel")
      return { runningRow, queuedRow }
    }).pipe(Effect.provide(dbLayer))

    expect(Option.getOrThrow(result.runningRow.startedAt) <= Option.getOrThrow(result.runningRow.completedAt)).toBe(
      true,
    )
    expect(result.runningRow.error).toEqual(Option.some("Job cancelled"))
    expect(result.runningRow.status).toBe("cancelled")

    expect(result.queuedRow.startedAt).toEqual(Option.none())
    expect(Option.isSome(result.queuedRow.completedAt)).toBe(true)
    expect(result.queuedRow.error).toEqual(Option.some("Job cancelled"))
    expect(result.queuedRow.status).toBe("cancelled")
  })

  effectTest("propagates SqlError when persisting completion fails after a worker failure", function* () {
    const error = yield* Effect.flip(
      Effect.gen(function* () {
        const sql = yield* SqlClient.SqlClient
        yield* sql`
            CREATE TRIGGER fail_completion_update
            BEFORE UPDATE OF completed_at ON jobs
            BEGIN
              SELECT RAISE(ABORT, 'simulated db completion failure');
            END
          `
        yield* runAllJobs([fakeJob("fail-with-db-error", "crash-exit")])
      }),
    ).pipe(Effect.provide(fakePoolLayer.pipe(Layer.provideMerge(dbLayer))))

    expect(error._tag).toBe("SqlError")
  })
})
