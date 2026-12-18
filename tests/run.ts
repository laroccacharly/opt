import { BunServices } from "@effect/platform-bun"
import { it } from "bun:test"
import { Effect, Layer, type Scope } from "effect"
import { Digest, SecureRandom } from "effect/crypto"
import { FetchHttpClient } from "effect/http"

import { OptClient } from "#shared"
import { Paths } from "../src/paths.ts"
import { NativeSolver } from "../src/solve/index.ts"

const pathsLayer = Paths.layer.pipe(Layer.provide(BunServices.layer))

// What every test can use: Bun's platform services, web crypto, the native solver and a client for the local
// server.
const testLayer = Layer.mergeAll(
  BunServices.layer,
  pathsLayer,
  FetchHttpClient.layer,
  OptClient.local,
  Digest.layerWebCrypto,
  SecureRandom.layerWebCrypto,
  NativeSolver.Default.pipe(Layer.provide(Layer.mergeAll(BunServices.layer, pathsLayer))),
)

type TestServices = Layer.Success<typeof testLayer> | Scope.Scope

// One test written as an Effect, like @effect/vitest's `it.effect`: the generator runs in a scope that closes
// when the test ends, and a failure fails the test with its Cause.
export const effectTest = (
  name: string,
  body: () => Generator<Effect.Effect<any, any, TestServices>, void, never>,
  timeoutMs?: number,
): void =>
  // oxlint-disable-next-line effecttsgo/any-unknown-in-error-context -- a test fails with whatever its Effect fails with
  it(name, () => Effect.runPromise(Effect.gen(body).pipe(Effect.scoped, Effect.provide(testLayer))), timeoutMs)
