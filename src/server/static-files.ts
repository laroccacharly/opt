import { Effect, FileSystem, Option, type PlatformError, String } from "effect"
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http"

import { Paths, type PathsShape } from "../paths.ts"

// None for paths that climb out of the bundle directory.
const bundlePath = (paths: PathsShape, urlPath: string): Option.Option<string> => {
  const path = paths.resolve(paths.uiDistDir, `.${decodeURIComponent(urlPath)}`)
  if (String.startsWith(paths.relative(paths.uiDistDir, path), "..")) {
    return Option.none()
  }
  return Option.some(path)
}

// Unknown paths get the page, so the UI can own its routes.
const fileOrPage = (path: string, uiIndexPath: string) =>
  isFile(path).pipe(
    Effect.map((found) => {
      if (found) {
        return path
      }
      return uiIndexPath
    }),
  )

const isFile = Effect.fn("server.static-files.isFile")(
  function* (path: string): Effect.fn.Return<boolean, PlatformError.PlatformError, FileSystem.FileSystem> {
    const fs = yield* FileSystem.FileSystem
    const info = yield* fs.stat(path)
    return info.type === "File"
  },
  Effect.orElseSucceed(() => false),
)

const serveBundle = Effect.gen(function* () {
  const request = yield* HttpServerRequest.HttpServerRequest
  const url = new URL(request.url, "http://localhost")
  const paths = yield* Paths
  const path = bundlePath(paths, url.pathname)
  if (Option.isNone(path)) {
    return HttpServerResponse.text("Not found", { status: 404 })
  }
  const filePath = yield* fileOrPage(path.value, paths.uiIndexPath)
  return yield* HttpServerResponse.file(filePath)
}).pipe(Effect.orElseSucceed(() => HttpServerResponse.text("UI not built", { status: 503 })))

export const staticFilesRoutes = HttpRouter.addAll([
  HttpRouter.route("GET", "/", serveBundle),
  HttpRouter.route("GET", "/*", serveBundle),
])
