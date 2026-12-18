import { Query } from "effect/ui"
import { Effect, Schema } from "effect"

import { Comparison, ComparisonQuery, OptClient, OptRequestError } from "#shared"
import { POLL_INTERVAL, QUERY_STALE_TIME } from "../constants.ts"
import { requestFailed } from "./opt-api.ts"

export class ListComparisons extends Query.Service<ListComparisons>()("opt/ListComparisons", {
  args: ComparisonQuery,
  success: Schema.Array(Comparison),
  error: OptRequestError,
  staleTime: QUERY_STALE_TIME,
  refetchInterval: POLL_INTERVAL,
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const client = yield* OptClient
      return (query) =>
        client.charts.listComparisons({ query }).pipe(Effect.mapError(requestFailed("/api/comparisons")))
    }),
  )
}
