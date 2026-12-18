#!/usr/bin/env bun
import { BunRuntime, BunServices } from "@effect/platform-bun"
import { Effect, Layer } from "effect"
import { Command } from "effect/cli"
import { FetchHttpClient } from "effect/http"
import { serviceCommand } from "effect-lib/systemd"

import { OptClient } from "#shared/client"

import packageJson from "../../package.json" with { type: "json" }
import { SweepFileLoader } from "../adapters/sweep-file.ts"
import { Paths } from "../paths.ts"
import { makeOptService } from "../server/service.ts"
import { dbCommand } from "./db.ts"
import { metricsCommand } from "./metrics.ts"
import { miplibCommand } from "./miplib.ts"
import { sweepCommand } from "./sweep.ts"

const pathsLayer = Paths.layer.pipe(Layer.provide(BunServices.layer))

const services = Layer.mergeAll(
  BunServices.layer,
  pathsLayer,
  FetchHttpClient.layer,
  SweepFileLoader.layer,
  OptClient.local,
)

const program = Effect.gen(function* () {
  const paths = yield* Paths
  const cli = Command.make("opt").pipe(
    Command.withDescription("Local optimization engine and benchmarking CLI"),
    Command.withSubcommands([
      dbCommand,
      metricsCommand,
      miplibCommand,
      sweepCommand,
      serviceCommand(makeOptService(paths)),
    ]),
  )
  yield* Command.run(cli, { version: packageJson.version })
})

program.pipe(Effect.provide(services), BunRuntime.runMain)
