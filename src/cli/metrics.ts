import { Console, Effect } from "effect"
import { Command } from "effect/cli"

import { OptClient } from "#shared/client"
import { OptRequestError } from "#shared/errors"
import type { RelativeMetricsRefresh } from "#shared/metrics"

const REFRESH_ENDPOINT = "/api/metrics/refresh"

export const formatMetricsRefresh = (refresh: RelativeMetricsRefresh): string =>
  `refreshed relative metrics on ${refresh.instances} instances: ${refresh.jobs} jobs changed`

export const runMetricsRefresh = Effect.fn("cli.metrics.runMetricsRefresh")(function* (): Effect.fn.Return<
  RelativeMetricsRefresh,
  OptRequestError,
  OptClient
> {
  const refresh = yield* OptClient.use((client) => client.metrics.refresh()).pipe(
    Effect.catchTag(["HttpClientError", "SchemaError"], (error) =>
      Effect.fail(
        new OptRequestError({
          endpoint: REFRESH_ENDPOINT,
          cause: `${error.message}. Start it with "opt service install" or "opt service run".`,
        }),
      ),
    ),
  )
  yield* Console.log(formatMetricsRefresh(refresh))
  return refresh
})

const metricsRefreshCommand = Command.make("refresh", {}, () => runMetricsRefresh()).pipe(
  Command.withDescription(
    "Recompute every job's best known objective and primal gap from all jobs on its instance; the server keeps them current as jobs finish, so this is for jobs recorded before",
  ),
  Command.withExamples([{ command: "opt metrics refresh", description: "Recompute the relative metrics of every job" }]),
)

export const metricsCommand = Command.make("metrics").pipe(
  Command.withDescription("Maintain metrics that compare jobs on the same instance"),
  Command.withSubcommands([metricsRefreshCommand]),
)
