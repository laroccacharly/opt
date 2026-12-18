import { Query } from "effect/ui"
import { Effect } from "effect"

import { Health, OptClient, OptRequestError } from "#shared"
import { POLL_INTERVAL, QUERY_STALE_TIME } from "../constants.ts"
import { requestFailed } from "./opt-api.ts"

export class GetHealth extends Query.Service<GetHealth>()("opt/GetHealth", {
  success: Health,
  error: OptRequestError,
  staleTime: QUERY_STALE_TIME,
  refetchInterval: POLL_INTERVAL,
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const client = yield* OptClient
      return () => client.jobs.health().pipe(Effect.mapError(requestFailed("/api/health")))
    }),
  )
}
