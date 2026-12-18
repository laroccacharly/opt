import { homedir } from "node:os"
import { Config, Context, Effect, Layer, Path } from "effect"

export const defaultSweepFile = "opt.sweeps.ts"
const queryOutputDir = "/tmp/opt"

export interface PathsShape {
  readonly join: Path.Path["join"]
  readonly resolve: Path.Path["resolve"]
  readonly dirname: Path.Path["dirname"]
  readonly relative: Path.Path["relative"]
  readonly repositoryDir: string
  readonly nativeLibPath: string
  readonly workerEntryPath: string
  readonly migrationsDir: string
  readonly uiEntryPath: string
  readonly uiDistDir: string
  readonly uiIndexPath: string
  readonly optDataDir: string
  readonly shellPath: string
  readonly defaultDbPath: string
  readonly miplibDataDir: string
  readonly miplibInstancesDir: string
  readonly miplibSolutionsPath: string
  readonly solutionFilePath: (ref: string) => string
  readonly queryCsvPath: (timestampMillis: number) => string
}

const resolveOptDataDir = (optPath: string, path: Path.Path): string => {
  if (optPath !== "") {
    return optPath
  }
  return path.join(homedir(), ".opt")
}

export class Paths extends Context.Service<Paths, PathsShape>()("opt/paths") {
  static readonly layer: Layer.Layer<Paths, never, Path.Path> = Layer.effect(
    Paths,
    Effect.gen(function* () {
      const path = yield* Path.Path
      const optPath = yield* Config.String("OPT_PATH").pipe(Config.withDefault(""), Effect.orDie)
      const shellPath = yield* Config.String("PATH").pipe(Config.withDefault(""), Effect.orDie)
      const repositoryDir = path.resolve(import.meta.dir, "..")
      const nativeLibPath = path.resolve(import.meta.dir, "../native/build/libopt.so")
      const workerEntryPath = path.resolve(import.meta.dir, "./worker/entry.ts")
      const migrationsDir = path.resolve(import.meta.dir, "../migrations")
      const uiEntryPath = path.resolve(import.meta.dir, "../ui/index.html")
      const uiDistDir = path.resolve(import.meta.dir, "../ui/dist")
      const uiIndexPath = path.join(uiDistDir, "index.html")
      // Root of all opt data (database, datasets); everything below is relative to it.
      const optDataDir = resolveOptDataDir(optPath, path)
      const defaultDbPath = path.join(optDataDir, "opt.db")
      const miplibDataDir = path.join(optDataDir, "data", "miplib")
      const miplibInstancesDir = path.join(miplibDataDir, "instances")
      const miplibSolutionsPath = path.join(miplibDataDir, "miplib2017.solu")
      // A job's solution file follows from its ref alone, so the database does not store it.
      const solutionsDir = path.join(optDataDir, "solutions")

      return Paths.of({
        join: path.join,
        resolve: path.resolve,
        dirname: path.dirname,
        relative: path.relative,
        repositoryDir,
        nativeLibPath,
        workerEntryPath,
        migrationsDir,
        uiEntryPath,
        uiDistDir,
        uiIndexPath,
        optDataDir,
        shellPath,
        defaultDbPath,
        miplibDataDir,
        miplibInstancesDir,
        miplibSolutionsPath,
        solutionFilePath: (ref: string): string => path.join(solutionsDir, `${ref}.parquet`),
        queryCsvPath: (timestampMillis: number): string => path.join(queryOutputDir, `query-${timestampMillis}.csv`),
      })
    }),
  )
}
