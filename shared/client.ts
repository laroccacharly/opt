import { Context, Layer } from "effect"
import { FetchHttpClient, HttpClient, HttpClientRequest } from "effect/http"
import { HttpApiClient } from "effect/http-api"

import { OptApi } from "./api.ts"
import { SERVER_HOST, SERVER_PORT } from "./constants.ts"

export class OptClient extends Context.Service<OptClient, HttpApiClient.ForApi<typeof OptApi>>()(
  "opt/shared/client/OptClient",
) {
  // An empty base URL calls the page's own origin, as the UI does.
  static readonly layer = (baseUrl: string) =>
    Layer.effect(
      OptClient,
      HttpApiClient.make(OptApi, {
        transformClient: HttpClient.mapRequest(HttpClientRequest.prependUrl(baseUrl)),
      }),
    )

  // The server on this machine, for the CLI and the MIPLIB suites.
  static readonly local = OptClient.layer(`http://${SERVER_HOST}:${SERVER_PORT}`).pipe(
    Layer.provide(FetchHttpClient.layer),
  )
}
