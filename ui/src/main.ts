import { BrowserHost } from "effect/ui/html"
import { Effect, Layer } from "effect"
import { FetchHttpClient } from "effect/http"
import { KeyValueStore } from "effect/persistence"

import { App } from "./components/app/app.ts"
import { PreferenceStorage } from "./components/app/preferences.ts"
import { appRoot } from "./root.ts"

// The saved preferences are the App's starting props, so they are read before it mounts.
const Main = Layer.effectDiscard(
  Effect.gen(function* () {
    const storage = yield* PreferenceStorage
    const saved = yield* storage.load
    yield* BrowserHost.mountEffect(App, { saved }, appRoot())
  }),
)

const preferenceStorageLayer = PreferenceStorage.layer.pipe(
  Layer.provide(KeyValueStore.layerStorage(() => globalThis.localStorage)),
)

// The browser entry point, where the app runs once.
// oxlint-disable-next-line ts-lint/no-run-promise
Layer.launch(Main.pipe(Layer.provide([preferenceStorageLayer, FetchHttpClient.layer]))).pipe(Effect.runFork)
