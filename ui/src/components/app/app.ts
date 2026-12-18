import { Component } from "effect/ui"
import { Layer } from "effect"

import { OptClient } from "#shared"
import { GetHealth } from "#queries/get-health"
import { ListComparisons } from "#queries/list-comparisons"
import { ListHistograms } from "#queries/list-histograms"
import { ListJobs } from "#queries/list-jobs"
import { ListSweeps } from "#queries/list-sweeps"
import { AppDef } from "./definition.ts"
import { initialModel } from "./model.ts"
import { SavePreferences } from "./preferences.ts"
import { subscriptions } from "./subscriptions.ts"
import { update } from "./update.ts"
import { appView } from "./view.ts"

export const AppNoDeps = AppDef.make({
  init: initialModel,
  update,
  subscriptions,
  view: appView,
})

const queriesLayer = Layer.mergeAll(
  GetHealth.layer,
  ListSweeps.layer,
  ListJobs.layer,
  ListHistograms.layer,
  ListComparisons.layer,
).pipe(
  Layer.provide(OptClient.layer(globalThis.location.origin)),
)

// Still needs PreferenceStorage, which the entry point provides since it also loads the saved preferences.
export const App = AppNoDeps.pipe(Component.provide(Layer.merge(queriesLayer, SavePreferences.layer)))
