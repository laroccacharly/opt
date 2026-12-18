import { Array, Console, Effect, type FileSystem, Option, type Path, pipe, type Schema, String } from "effect"
import { Argument, Command, Flag } from "effect/cli"

import { OptClient } from "#shared/client"
import {
  type AmbiguousSourceSweepError,
  type DuplicateSweepIdError,
  type InvalidJobThreadsError,
  type JobsActiveError,
  type MiplibNotSetupError,
  type ModelFileNotFoundError,
  OptRequestError,
  type SourceSweepNeedsSourceError,
  type UnknownMiplibInstanceError,
  type UnknownSourceSweepError,
} from "#shared/errors"
import { type DecodedParameters, parameterKeys } from "#shared/parameters"
import type { MissingSweepJob, PrunedSweepJob, SweepDefinition, SweepPlan, SweepPrune } from "#shared/sweep"

import { type SweepFileError, SweepFileLoader } from "../adapters/sweep-file.ts"
import { INPUT_HASH_DISPLAY_LENGTH } from "../constants.ts"
import { SweepNotFoundError } from "../errors.ts"
import { defaultSweepFile } from "../paths.ts"
import { selectWithSources } from "../sweeps/sources.ts"

const sweepIdArg = Argument.String("id").pipe(
  Argument.optional,
  Argument.withDescription("Sweep id to target; defaults to every sweep in the file"),
)

const fileFlag = Flag.String("file").pipe(
  Flag.withAlias("f"),
  Flag.withDefault(defaultSweepFile),
  Flag.withDescription("Path to the TypeScript sweep definition file"),
)

const yesFlag = Flag.Boolean("yes").pipe(
  Flag.withAlias("y"),
  Flag.withDefault(false),
  Flag.withDescription("Delete the orphaned jobs; without it, prune only lists them"),
)

const verboseFlag = Flag.Boolean("verbose").pipe(
  Flag.withAlias("v"),
  Flag.withDefault(false),
  Flag.withDescription("List each missing and orphaned job, not just the counts"),
)

const formatParameters = (parameters: DecodedParameters): string =>
  pipe(
    parameterKeys,
    Array.filter((key) => parameters[key] !== undefined),
    Array.map((key) => `${key}=${parameters[key]}`),
    Array.join(", "),
  )

const formatMissingJob = (job: MissingSweepJob): string =>
  `    + ${job.model} (${formatParameters(job.parameters)}) [${String.slice(job.inputHash, 0, INPUT_HASH_DISPLAY_LENGTH)}]`

export const formatSweepPlan = (plan: SweepPlan, verbose: boolean): string => {
  const lines = [
    `${plan.sweepId} — ${plan.name}`,
    `  total: ${plan.total}  done: ${plan.done}  failed: ${plan.failed}  inProgress: ${plan.inProgress}  missing: ${plan.missing}  orphaned: ${plan.orphaned}`,
  ]
  if (!verbose) {
    return Array.join(lines, "\n")
  }
  if (plan.missingJobs.length > 0) {
    lines.push(`  missing (${plan.missingJobs.length}):`)
    lines.push(...Array.map(plan.missingJobs, formatMissingJob))
  }
  if (plan.orphanedRefs.length > 0) {
    lines.push(`  orphaned (${plan.orphanedRefs.length}):`)
    lines.push(...Array.map(plan.orphanedRefs, (ref) => `    ~ ${ref}`))
  }
  return Array.join(lines, "\n")
}

export const formatSweepApply = (plan: SweepPlan): string =>
  Array.join(
    [
    `${plan.sweepId} — ${plan.name}`,
    `  submitted: ${plan.missing}  (total: ${plan.total}, done: ${plan.done}, failed: ${plan.failed}, inProgress: ${plan.inProgress}, orphaned: ${plan.orphaned})`,
    ],
    "\n",
  )

const countBySweep = (jobs: ReadonlyArray<PrunedSweepJob>): ReadonlyArray<string> => {
  const counts = new Map<string, number>()
  for (const job of jobs) {
    counts.set(job.sweepId, (counts.get(job.sweepId) ?? 0) + 1)
  }
  return Array.map([...counts], ([sweepId, count]) => `    - ${sweepId}: ${count}`)
}

const pruneHeadline = (prune: SweepPrune): string => {
  if (prune.dryRun) {
    return `would prune ${prune.pruned.length} orphaned jobs (dry run; add --yes to delete them)`
  }
  return `pruned ${prune.pruned.length} orphaned jobs`
}

export const formatSweepPrune = (prune: SweepPrune): string =>
  Array.join([pruneHeadline(prune), ...countBySweep(prune.pruned)], "\n")

interface SelectedSweeps {
  readonly sweeps: ReadonlyArray<SweepDefinition>
  readonly targetIds?: ReadonlyArray<string>
}

const selectSweeps = (
  sweeps: ReadonlyArray<SweepDefinition>,
  id: Option.Option<string>,
  filePath: string,
): Effect.Effect<SelectedSweeps, SweepNotFoundError> => {
  if (Option.isNone(id)) {
    return Effect.succeed({ sweeps })
  }
  const target = Array.findFirst(sweeps, (sweep) => sweep.id === id.value)
  if (Option.isNone(target)) {
    return Effect.fail(new SweepNotFoundError({ id: id.value, path: filePath }))
  }
  return Effect.succeed({
    sweeps: selectWithSources(sweeps, target.value),
    targetIds: [id.value],
  })
}

const unreachable = (endpoint: string) => (error: { readonly message: string }) =>
  new OptRequestError({
    endpoint,
    cause: `${error.message}. Start it with "opt service install" or "opt service run".`,
  })

// A sweep command fails on a bad sweep file, an unreachable server, or a sweep the server rejects.
type SweepCommandError =
  | SweepFileError
  | OptRequestError
  | Schema.SchemaError
  | DuplicateSweepIdError
  | UnknownSourceSweepError
  | AmbiguousSourceSweepError
  | SourceSweepNeedsSourceError
  | UnknownMiplibInstanceError
  | MiplibNotSetupError
  | ModelFileNotFoundError
  | InvalidJobThreadsError

type SweepCommandServices = SweepFileLoader | OptClient | FileSystem.FileSystem | Path.Path

export interface SweepCommandInput {
  readonly id: Option.Option<string>
  readonly file: string
}

export interface SweepPlanInput extends SweepCommandInput {
  readonly verbose: boolean
}

const loadSelectedSweeps = Effect.fn("cli.sweep.loadSelectedSweeps")(function* (
  input: SweepCommandInput,
): Effect.fn.Return<
  SelectedSweeps,
  SweepNotFoundError | SweepFileError,
  SweepFileLoader | FileSystem.FileSystem | Path.Path
> {
  const loader = yield* SweepFileLoader
  const allSweeps = yield* loader.load(input.file)
  return yield* selectSweeps(allSweeps, input.id, input.file)
})

const targetedPayload = ({ sweeps, targetIds }: SelectedSweeps) => {
  if (targetIds === undefined) {
    return { sweeps }
  }
  return { sweeps, targetIds }
}

export const runSweepPlan = Effect.fn("cli.sweep.runSweepPlan")(function* (
  input: SweepPlanInput,
): Effect.fn.Return<ReadonlyArray<SweepPlan>, SweepCommandError | SweepNotFoundError, SweepCommandServices> {
  const selected = yield* loadSelectedSweeps(input)
  const plans = yield* OptClient.use((client) => client.sweeps.plan({ payload: targetedPayload(selected) })).pipe(
    Effect.catchTag("HttpClientError", (error) => error.pipe(unreachable("/api/sweeps/plan"), Effect.fail)),
  )
  for (const plan of plans) {
    yield* Console.log(formatSweepPlan(plan, input.verbose))
  }
  return plans
})

export const runSweepApply = Effect.fn("cli.sweep.runSweepApply")(function* (
  input: SweepCommandInput,
): Effect.fn.Return<ReadonlyArray<SweepPlan>, SweepCommandError | SweepNotFoundError, SweepCommandServices> {
  const selected = yield* loadSelectedSweeps(input)
  const plans = yield* OptClient.use((client) => client.sweeps.apply({ payload: targetedPayload(selected) })).pipe(
    Effect.catchTag("HttpClientError", (error) => error.pipe(unreachable("/api/sweeps/apply"), Effect.fail)),
  )
  for (const plan of plans) {
    yield* Console.log(formatSweepApply(plan))
  }
  return plans
})

export interface SweepPruneInput {
  readonly file: string
  readonly yes: boolean
}

export const runSweepPrune = Effect.fn("cli.sweep.runSweepPrune")(function* (
  input: SweepPruneInput,
): Effect.fn.Return<SweepPrune, SweepCommandError | JobsActiveError, SweepCommandServices> {
  const loader = yield* SweepFileLoader
  const sweeps = yield* loader.load(input.file)
  const prune = yield* OptClient.use((client) =>
    client.sweeps.prune({ payload: { sweeps, dryRun: !input.yes } }),
  ).pipe(Effect.catchTag("HttpClientError", (error) => error.pipe(unreachable("/api/sweeps/prune"), Effect.fail)))
  yield* Console.log(formatSweepPrune(prune))
  return prune
})

const sweepPlanCommand = Command.make(
  "plan",
  { id: sweepIdArg, file: fileFlag, verbose: verboseFlag },
  Effect.fn("cli.sweep.plan")(function* (input) {
    yield* runSweepPlan(input)
  }),
).pipe(
  Command.withDescription("Compare declared sweeps against the database without submitting jobs"),
  Command.withExamples([
    { command: "opt sweep plan", description: "Plan every sweep in opt.sweeps.ts" },
    { command: "opt sweep plan toy-example --file opt.sweeps.ts", description: "Plan a single sweep" },
    { command: "opt sweep plan -v", description: "Also list each missing and orphaned job" },
  ]),
)

const sweepApplyCommand = Command.make(
  "apply",
  { id: sweepIdArg, file: fileFlag },
  Effect.fn("cli.sweep.apply")(function* (input) {
    yield* runSweepApply(input)
  }),
).pipe(
  Command.withDescription("Submit missing jobs for declared sweeps"),
  Command.withExamples([
    { command: "opt sweep apply", description: "Apply every sweep in opt.sweeps.ts" },
    { command: "opt sweep apply toy-example", description: "Apply a single sweep" },
  ]),
)

const sweepPruneCommand = Command.make(
  "prune",
  { file: fileFlag, yes: yesFlag },
  Effect.fn("cli.sweep.prune")(function* (input) {
    yield* runSweepPrune(input)
  }),
).pipe(
  Command.withDescription(
    "List sweep jobs the sweep file does not declare, and delete them with --yes; deleting fails while any job is queued or running",
  ),
  Command.withExamples([
    { command: "opt sweep prune", description: "List what would be deleted" },
    { command: "opt sweep prune --yes", description: "Delete every orphaned job" },
  ]),
)

export const sweepCommand = Command.make("sweep").pipe(
  Command.withDescription("Plan, apply and prune declarative sweeps"),
  Command.withSubcommands([sweepPlanCommand, sweepApplyCommand, sweepPruneCommand]),
)
