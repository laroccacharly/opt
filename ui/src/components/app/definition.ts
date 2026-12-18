import { Html } from "effect/ui/html"

import { GetHealth } from "#queries/get-health"
import { ListComparisons } from "#queries/list-comparisons"
import { ListHistograms } from "#queries/list-histograms"
import { ListJobs } from "#queries/list-jobs"
import { ListSweeps } from "#queries/list-sweeps"
import { JOBS_QUERY_DEBOUNCE } from "../../constants.ts"
import { comparisonQueryOf, jobFilterOf } from "./filter.ts"
import { AppMessage } from "./messages.ts"
import { AppModel, AppProps } from "./model.ts"

// The App's shape, which its update and view are typed against.
export const AppDef = Html.component({
  name: "App",
  props: AppProps,
  model: AppModel,
  message: AppMessage,
  queries: {
    health: { query: GetHealth, args: () => ({}) },
    sweeps: { query: ListSweeps, args: () => ({}) },
    jobs: {
      query: ListJobs,
      debounce: JOBS_QUERY_DEBOUNCE,
      args: ({ model }) => jobFilterOf(model),
    },
    histograms: { query: ListHistograms, args: ({ model }) => model.scope },
    comparisons: { query: ListComparisons, args: ({ model }) => comparisonQueryOf(model) },
  },
})
