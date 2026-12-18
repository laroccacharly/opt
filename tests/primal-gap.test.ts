import { BunServices } from "@effect/platform-bun"
import { describe, expect, it } from "bun:test"
import { Array, Effect, FileSystem, Layer, Option, Path, Record } from "effect"
import { SqlClient } from "effect/sql"

import type { JobRequest } from "#shared/job"
import { getJobByRef, memoryDbLayer, refreshRelativeMetrics } from "../src/db/index.ts"
import { type InstanceJob, bestKnownObjective, primalGap } from "../src/metrics/primal-gap.ts"
import { WorkerPool, runAllJobs } from "../src/worker/index.ts"
import { effectTest } from "./run.ts"
import { valueOf } from "./option.ts"
import { toyMipPath } from "./paths.ts"

// minimize -3x - 2y s.t. 2x + 2y <= 5, 0 <= x <= upperX, 0 <= y <= 2, x, y integer.
const toyMip = (upperX: number) =>
  Array.join(
    [
      "NAME          TOYMIP",
      "ROWS",
      " N  OBJ",
      " L  R1",
      "COLUMNS",
      "    MARK0000  'MARKER'                 'INTORG'",
      "    X         OBJ       -3.0",
      "    X         R1         2.0",
      "    Y         OBJ       -2.0",
      "    Y         R1         2.0",
      "    MARK0001  'MARKER'                 'INTEND'",
      "RHS",
      "    RHS1      R1         5.0",
      "BOUNDS",
      ` UP BND1      X          ${upperX.toFixed(1)}`,
      " UP BND1      Y          2.0",
      "ENDATA",
      "",
    ],
    "\n",
  )

// maximize x s.t. x <= rhs, x integer.
const maxMip = (rhs: number) =>
  Array.join(
    [
      "NAME          MAXMIP",
      "OBJSENSE",
      "    MAX",
      "ROWS",
      " N  OBJ",
      " L  R1",
      "COLUMNS",
      "    MARK0000  'MARKER'                 'INTORG'",
      "    X         OBJ        1.0",
      "    X         R1         1.0",
      "    MARK0001  'MARKER'                 'INTEND'",
      "RHS",
      `    RHS1      R1         ${rhs.toFixed(1)}`,
      "BOUNDS",
      " UP BND1      X          10.0",
      "ENDATA",
      "",
    ],
    "\n",
  )

// minimize x s.t. x >= 2, x binary: no feasible solution.
const infeasibleMip = Array.join(
  [
    "NAME          INFEAS",
    "ROWS",
    " N  OBJ",
    " G  R1",
    "COLUMNS",
    "    MARK0000  'MARKER'                 'INTORG'",
    "    X         OBJ        1.0",
    "    X         R1         1.0",
    "    MARK0001  'MARKER'                 'INTEND'",
    "RHS",
    "    RHS1      R1         2.0",
    "BOUNDS",
    " BV BND1      X",
    "ENDATA",
    "",
  ],
  "\n",
)

const dbLayer = memoryDbLayer.pipe(Layer.provideMerge(BunServices.layer))

const writeModels = Effect.fn("test.writeModels")(function* (files: Record.ReadonlyRecord<string, string>) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const dir = yield* fs.makeTempDirectoryScoped({ prefix: "opt-primal-gap-" })
  const written = yield* Effect.forEach(
    Record.toEntries(files),
    ([name, contents]) => {
      const file = path.join(dir, `${name}.mps`)
      return fs.writeFileString(file, contents).pipe(Effect.as([name, file] as const))
    },
    { concurrency: 1 },
  )
  return Record.fromEntries(written)
})

const clearRelativeMetrics = SqlClient.SqlClient.use(
  (sql) => sql`UPDATE jobs SET best_known_objective = NULL, primal_gap = NULL`,
)

describe("primal gap", () => {
  it("follows Berthold's definition for any objective sense", () => {
    expect(primalGap(Option.some(-6), -6)).toBe(0)
    expect(primalGap(Option.some(-5), -6)).toBeCloseTo(1 / 6)
    expect(primalGap(Option.some(3), 4)).toBeCloseTo(0.25)
    expect(primalGap(Option.some(0), 0)).toBe(0)
    expect(primalGap(Option.some(0), 5)).toBe(1)
    expect(primalGap(Option.some(-1), 1)).toBe(1)
    expect(primalGap(Option.none(), -6)).toBe(1)
  })

  it("ignores missing objective senses when all recorded senses on the instance agree", () => {
    const job = (overrides: Partial<InstanceJob>): InstanceJob => ({
      id: 1,
      instance: Option.some("inst"),
      status: "done",
      relax: Option.some(false),
      hasSolution: Option.some(true),
      objectiveValue: Option.some(10),
      objectiveSense: Option.none(),
      bestKnownObjective: Option.none(),
      primalGap: Option.none(),
      ...overrides,
    })

    // Pre-migration feasible job with missing sense + newer job with recorded sense.
    expect(
      bestKnownObjective([
        job({ id: 1, objectiveValue: Option.some(5), objectiveSense: Option.none() }),
        job({ id: 2, objectiveValue: Option.some(10), objectiveSense: Option.some("minimize") }),
      ]),
    ).toEqual(Option.some(5))

    // Pre-migration feasible job paired only with a relaxation that recorded the sense.
    expect(
      bestKnownObjective([
        job({ id: 1, objectiveValue: Option.some(5), objectiveSense: Option.none() }),
        job({ id: 2, relax: Option.some(true), objectiveValue: Option.some(1), objectiveSense: Option.some("minimize") }),
      ]),
    ).toEqual(Option.some(5))

    // Still none when no job recorded a sense or when recorded senses disagree.
    expect(bestKnownObjective([job({ id: 1, objectiveValue: Option.some(5), objectiveSense: Option.none() })])).toEqual(
      Option.none(),
    )
    expect(
      bestKnownObjective([
        job({ id: 1, objectiveValue: Option.some(5), objectiveSense: Option.some("minimize") }),
        job({ id: 2, objectiveValue: Option.some(10), objectiveSense: Option.some("maximize") }),
      ]),
    ).toEqual(Option.none())
  })

  effectTest("compares each finished job against the best one on its instance", function* () {
    const result = yield* Effect.gen(function* () {
      const models = yield* writeModels({
        worse: toyMip(1),
        infeasible: infeasibleMip,
        max4: maxMip(4),
        max3: maxMip(3),
      })
      // The toy MIP's optimum is -6; capping x at 1 gives -5.
      const requests: ReadonlyArray<JobRequest> = [
        { ref: "best", path: toyMipPath },
        { ref: "worse", path: models["worse"]!, instance: "toy-mip" },
        { ref: "relaxed", path: toyMipPath, parameters: { relax: true } },
        { ref: "no-solution", path: models["infeasible"]!, instance: "toy-mip" },
        { ref: "max-best", path: models["max4"]!, instance: "max" },
        { ref: "max-worse", path: models["max3"]!, instance: "max" },
      ]
      yield* runAllJobs(requests).pipe(Effect.provide(WorkerPool.Default))
      const rows = () => Effect.forEach(requests, (request) => getJobByRef(request.ref ?? ""), { concurrency: 1 })
      const live = yield* rows()
      yield* clearRelativeMetrics
      const refresh = yield* refreshRelativeMetrics("all")
      const refreshed = yield* rows()
      const again = yield* refreshRelativeMetrics("all")
      return { live, refresh, refreshed, again }
    }).pipe(Effect.scoped, Effect.provide(dbLayer))

    expect(result.refreshed).toEqual(result.live)
    expect(result.refresh).toEqual({ instances: 2, jobs: 6 })
    // Nothing moved since, so nothing is written.
    expect(result.again).toEqual({ instances: 2, jobs: 0 })
    const [best, worse, relaxed, noSolution, maxBest, maxWorse] = result.live
    expect(best).toMatchObject({
      objectiveSense: Option.some("minimize"),
      bestKnownObjective: Option.some(-6),
      primalGap: Option.some(0),
    })
    expect(worse?.bestKnownObjective).toEqual(Option.some(-6))
    expect(valueOf(worse?.primalGap)).toBeCloseTo(1 / 6)
    expect(relaxed).toMatchObject({
      objectiveValue: Option.some(-7),
      bestKnownObjective: Option.some(-6),
      primalGap: Option.none(),
    })
    expect(noSolution).toMatchObject({
      status: "done",
      hasSolution: Option.some(false),
      primalGap: Option.some(1),
    })
    expect(maxBest).toMatchObject({
      objectiveSense: Option.some("maximize"),
      bestKnownObjective: Option.some(4),
      primalGap: Option.some(0),
    })
    expect(valueOf(maxWorse?.primalGap)).toBeCloseTo(0.25)
  })
})
