import { BunServices } from "@effect/platform-bun"
import { describe, expect } from "bun:test"
import { Array, Effect, FileSystem, Layer, Option, Path, Record } from "effect"
import { parquetMetadata, parquetReadObjects } from "hyparquet"

import type { JobRequest } from "#shared/job"
import { getJobByRef, memoryDbLayer } from "../src/db/index.ts"
import { Paths } from "../src/paths.ts"
import { WorkerPool, runAllJobs, submitJob } from "../src/worker/index.ts"
import { effectTest } from "./run.ts"
import { toyMipPath } from "./paths.ts"

// toy-mip.mps minimizes -3x - 2y.
const toyMipCost = [-3, -2]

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

const pathsLayer = Paths.layer.pipe(Layer.provide(BunServices.layer))
const dbLayer = memoryDbLayer.pipe(Layer.provideMerge(Layer.mergeAll(BunServices.layer, pathsLayer)))

// The real worker, pointed at a scratch OPT_PATH so solution files land there.
const workerWithOptPath = (optPath: string, workerEntryPath: string) => ({
  command: "env",
  args: [`OPT_PATH=${optPath}`, process.execPath, workerEntryPath],
})

const readSolution = Effect.fn("tests.solution-file.readSolution")(function* (bytes: Uint8Array) {
  const file = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
  const rows = yield* Effect.promise(() => parquetReadObjects({ file }))
  const metadata = parquetMetadata(file)
  const footer = metadata.key_value_metadata ?? []
  return {
    columns: Array.map(metadata.schema.slice(1), (element) => element.name),
    rows: Array.map(rows, (row) => ({ col_index: Number(row["col_index"]), value: Number(row["value"]) })),
    footer: Record.fromEntries(Array.map(footer, ({ key, value }) => [key, value])),
  }
})

describe("solution files", () => {
  effectTest(
    "writes the final solution of each job that does not opt out to <OPT_PATH>/solutions/<ref>.parquet",
    function* () {
      const result = yield* Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        const path = yield* Path.Path
        const paths = yield* Paths
        const optPath = yield* fs.makeTempDirectoryScoped({ prefix: "opt-solution-test-" })
        const infeasiblePath = path.join(optPath, "infeasible.mps")
        yield* fs.writeFileString(infeasiblePath, infeasibleMps)

        const jobs: ReadonlyArray<JobRequest> = [
          { path: toyMipPath, sweepId: "sol", ref: "sol/mip" },
          {
            path: toyMipPath,
            sweepId: "sol",
            ref: "sol/lp",
            parameters: { relax: true, writeSolution: true },
          },
          { path: toyMipPath, sweepId: "sol", ref: "sol/opted-out", parameters: { writeSolution: false } },
          {
            path: infeasiblePath,
            sweepId: "sol",
            ref: "sol/infeasible",
            parameters: { writeSolution: true },
          },
        ]
        yield* runAllJobs(jobs).pipe(
          Effect.provide(WorkerPool.layer({ worker: workerWithOptPath(optPath, paths.workerEntryPath) })),
        )

        const solutionPath = (ref: string) => path.join(optPath, "solutions", `${ref}.parquet`)
        const mipJob = yield* getJobByRef("sol/mip")
        const infeasibleJob = yield* getJobByRef("sol/infeasible")
        return {
          mipJob,
          infeasibleJob,
          mip: yield* fs.readFile(solutionPath("sol/mip")),
          lp: yield* fs.readFile(solutionPath("sol/lp")),
          optedOutExists: yield* fs.exists(solutionPath("sol/opted-out")),
          infeasibleExists: yield* fs.exists(solutionPath("sol/infeasible")),
          leftovers: yield* fs.readDirectory(path.join(optPath, "solutions", "sol")),
        }
      }).pipe(Effect.scoped, Effect.provide(dbLayer))

      expect(result.mipJob.status).toBe("done")
      expect(result.mipJob.solutionSaved).toEqual(Option.some(true))
      expect(Option.getOrThrow(result.mipJob.solutionSaveSec)).toBeGreaterThanOrEqual(0)
      expect(result.mipJob.zeroRatio).toEqual(Option.some(0.5))
      const mip = yield* readSolution(result.mip)
      expect(Array.map(mip.rows, (row) => row.col_index)).toEqual([0, 1])
      expect(Array.map(mip.rows, (row) => row.value + 0)).toEqual([2, 0])
      const objective = Array.reduce(mip.rows, 0, (sum, row) => sum + (toyMipCost[row.col_index] ?? 0) * row.value)
      expect(objective).toBeCloseTo(Option.getOrThrow(result.mipJob.objectiveValue))
      expect(mip.footer).toMatchObject({
        ref: "sol/mip",
        sweepId: "sol",
        instance: "toy-mip",
        status: "optimal",
        objective: "-6",
        highsVersion: "1.16.1",
      })

      const lp = yield* readSolution(result.lp)
      expect(Array.map(lp.rows, (row) => row.value + 0)).toEqual([2, 0.5])
      // An LP has duals, saved for lp-rank children; a MIP solve has none.
      expect(lp.columns).toEqual(["col_index", "value", "reduced_cost"])
      expect(mip.columns).toEqual(["col_index", "value"])

      expect(result.optedOutExists).toBe(false)
      expect(result.infeasibleJob.status).toBe("done")
      expect(result.infeasibleJob.solveStatus).toEqual(Option.some("infeasible"))
      expect(result.infeasibleExists).toBe(false)
      expect(result.infeasibleJob.solutionSaved).toEqual(Option.some(false))
      expect(result.infeasibleJob.solutionSaveSec).toEqual(Option.none())
      expect(result.infeasibleJob.zeroRatio).toEqual(Option.none())
      expect([...result.leftovers].sort()).toEqual(["lp.parquet", "mip.parquet"])
    },
  )

  effectTest("rejects a ref that is not a safe relative path", function* () {
    const error = yield* Effect.flip(
      submitJob({ path: toyMipPath, ref: "../escape", parameters: { writeSolution: true } }),
    ).pipe(Effect.provide(WorkerPool.Default.pipe(Layer.provideMerge(dbLayer))))

    expect(error._tag).toBe("InvalidSolveArgumentError")
  })
})
