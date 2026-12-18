import { Effect, FileSystem, Option, type PlatformError, String } from "effect"

import { MiplibNotSetupError } from "../errors.ts"
import { Paths } from "../paths.ts"

export type MiplibSolutionStatus = "opt" | "best" | "inf" | "unbd" | "unkn"

export interface MiplibSolution {
  readonly name: string
  readonly status: MiplibSolutionStatus
  readonly objective: Option.Option<number>
}

const STATUS_BY_TAG: Readonly<Record<string, MiplibSolutionStatus>> = {
  "=opt=": "opt",
  "=best=": "best",
  "=inf=": "inf",
  "=unbd=": "unbd",
  "=unkn=": "unkn",
}

const parseObjective = (status: MiplibSolutionStatus, raw?: string): Option.Option<number> => {
  if ((status !== "opt" && status !== "best") || raw === undefined) {
    return Option.none()
  }
  const value = Number(raw)
  if (!Number.isFinite(value)) {
    return Option.none()
  }
  return Option.some(value)
}

const parseSolutionLine = (line: string): Option.Option<MiplibSolution> => {
  const trimmed = String.trim(line)
  if (trimmed.length === 0 || String.startsWith(trimmed, "#")) {
    return Option.none()
  }
  const [tag, name, raw] = String.split(trimmed, /\s+/)
  if (name === undefined) {
    return Option.none()
  }
  const status = STATUS_BY_TAG[tag]
  if (status === undefined) {
    return Option.none()
  }
  return Option.some({ name, status, objective: parseObjective(status, raw) })
}

const parseMiplibSolutions = (content: string): ReadonlyMap<string, MiplibSolution> => {
  const solutions = new Map<string, MiplibSolution>()
  for (const line of String.split(content, /\r?\n/)) {
    const parsed = parseSolutionLine(line)
    if (Option.isSome(parsed)) {
      solutions.set(parsed.value.name, parsed.value)
    }
  }
  return solutions
}

export const loadMiplibSolutions: Effect.Effect<
  ReadonlyMap<string, MiplibSolution>,
  MiplibNotSetupError | PlatformError.PlatformError,
  FileSystem.FileSystem | Paths
> = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem
  const paths = yield* Paths
  if (!(yield* fs.exists(paths.miplibSolutionsPath))) {
    return yield* new MiplibNotSetupError({ dir: paths.miplibDataDir })
  }
  const content = yield* fs.readFileString(paths.miplibSolutionsPath)
  return parseMiplibSolutions(content)
})
