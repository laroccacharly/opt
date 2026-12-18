import { Query } from "effect/ui"
import { Effect, Schema } from "effect"

import { Histogram, JobScope, OptClient, OptRequestError } from "#shared"
import { POLL_INTERVAL, QUERY_STALE_TIME } from "../constants.ts"
import { requestFailed } from "./opt-api.ts"

export class ListHistograms extends Query.Service<ListHistograms>()("opt/ListHistograms", {
  args: JobScope,
  success: Schema.Array(Histogram),
  error: OptRequestError,
  staleTime: QUERY_STALE_TIME,
  refetchInterval: POLL_INTERVAL,
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const client = yield* OptClient
      return (query) =>
        client.charts.listHistograms({ query }).pipe(Effect.mapError(requestFailed("/api/histograms")))
    }),
  )
}
