import { Console, Effect } from "effect"
import { Command } from "effect/cli"

import { getMiplibStatus, setupMiplib } from "../miplib/index.ts"
import { Paths } from "../paths.ts"

const miplibSetupCommand = Command.make(
  "setup",
  {},
  Effect.fn("cli.miplib.setup")(function* () {
    const paths = yield* Paths
    const status = yield* getMiplibStatus
    if (status.ready) {
      yield* Console.log(
        `MIPLIB data already set up (${status.instanceCount} instances) in ${paths.miplibDataDir}, skipping.`,
      )
      return
    }

    yield* Console.log(`Setting up MIPLIB 2017 benchmark dataset in ${paths.miplibDataDir}...`)
    const result = yield* setupMiplib
    yield* Console.log(
      `MIPLIB setup complete (${result.instanceCount} instances) in ${paths.miplibDataDir}.`,
    )
  }),
).pipe(
  Command.withDescription("Download and extract the MIPLIB 2017 benchmark dataset"),
  Command.withExamples([
    { command: "opt miplib setup", description: "Download MIPLIB 2017 benchmark data if missing" },
  ]),
)

export const miplibCommand = Command.make("miplib").pipe(
  Command.withDescription("Manage the MIPLIB 2017 benchmark dataset"),
  Command.withSubcommands([miplibSetupCommand]),
)
