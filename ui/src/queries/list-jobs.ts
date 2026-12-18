import { Query } from "effect/ui"
import { Effect } from "effect"

import { JobFilter, JobList, OptClient, OptRequestError } from "#shared"
import { POLL_INTERVAL, QUERY_STALE_TIME } from "../constants.ts"
import { requestFailed } from "./opt-api.ts"

export class ListJobs extends Query.Service<ListJobs>()("opt/ListJobs", {
  args: JobFilter,
  success: JobList,
  error: OptRequestError,
  staleTime: QUERY_STALE_TIME,
  refetchInterval: POLL_INTERVAL,
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const client = yield* OptClient
      return (query) => client.jobs.listJobs({ query }).pipe(Effect.mapError(requestFailed("/api/jobs")))
    }),
  )
}
