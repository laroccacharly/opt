import { Query } from "effect/ui"
import { Effect, Schema } from "effect"

import { OptClient, OptRequestError, SweepSummary } from "#shared"
import { POLL_INTERVAL, QUERY_STALE_TIME } from "../constants.ts"
import { requestFailed } from "./opt-api.ts"

export class ListSweeps extends Query.Service<ListSweeps>()("opt/ListSweeps", {
  success: Schema.Array(SweepSummary),
  error: OptRequestError,
  staleTime: QUERY_STALE_TIME,
  refetchInterval: POLL_INTERVAL,
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const client = yield* OptClient
      return () => client.jobs.listSweeps().pipe(Effect.mapError(requestFailed("/api/sweeps")))
    }),
  )
}
