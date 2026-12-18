import { Array, Effect, Option, Order, pipe, Record, Schema } from "effect"
import { Digest } from "effect/crypto"

import type { DataSourceName } from "#shared/constants"
import {
  type DecodedParameters,
  type ParameterKey,
  defaultParameters,
  parameterDefinitions,
  parameterKeys,
} from "#shared/parameters"

export interface InputHashFields {
  // SHA-256 of the model file's bytes, so the hash follows the content, not the path.
  readonly modelSha256: string
  readonly parameters: DecodedParameters
  readonly highsVersion: string
  // The input hash of each source job the job reads; the entry is omitted when it reads none.
  readonly sourceInputHashes: ReadonlyArray<readonly [DataSourceName, string]>
}

const textEncoder = new TextEncoder()

const isHashed = (parameters: DecodedParameters, key: ParameterKey): boolean =>
  parameterDefinitions[key].hash !== "whenSet" || parameters[key] !== defaultParameters[key]

const HashValue = Schema.OptionFromNullOr(Schema.Union([Schema.String, Schema.Finite, Schema.Boolean]))
const HashPayload = Schema.Record(Schema.String, HashValue)

type PayloadValue = Option.Option<string | number | boolean>
type PayloadEntry = readonly [string, PayloadValue]

const hashedParameters = (parameters: DecodedParameters): ReadonlyArray<PayloadEntry> =>
  pipe(
    parameterKeys,
    Array.filter((key) => isHashed(parameters, key)),
    Array.map((key): PayloadEntry => [key, Option.fromUndefinedOr(parameters[key])]),
  )

// By code unit, not locale, so the order never depends on the machine.
const byKey = Order.mapInput(Order.String, (entry: PayloadEntry) => entry[0])

const byName = Order.mapInput(Order.String, (entry: readonly [DataSourceName, string]) => entry[0])

// One entry, "incumbent=<hash>,lp=<hash>", sorted by name.
const sourcesEntry = (input: InputHashFields): ReadonlyArray<PayloadEntry> => {
  const sources = pipe(
    input.sourceInputHashes,
    Array.sort(byName),
    Array.map(([name, hash]) => `${name}=${hash}`),
  )
  if (sources.length === 0) {
    return []
  }
  return [["sources", Option.some(Array.join(sources, ","))]]
}

// Every field that affects a solve's outcome, in sorted key order so the JSON is canonical.
const inputHashPayload = (input: InputHashFields) =>
  pipe(
    [
      ["highsVersion", Option.some(input.highsVersion)] satisfies PayloadEntry,
      ["modelSha256", Option.some(input.modelSha256)] satisfies PayloadEntry,
      ...sourcesEntry(input),
      ...hashedParameters(input.parameters),
    ],
    Array.sort(byKey),
    Record.fromEntries,
  )

// The payload holds only strings, numbers, booleans and none, so encoding it cannot fail.
const encodePayload = (payload: ReturnType<typeof inputHashPayload>) =>
  Schema.encodeEffect(Schema.fromJsonString(HashPayload))(payload).pipe(Effect.orDie)

export const computeInputHash = Effect.fn("sweeps.input-hash.computeInputHash")(function* (
  input: InputHashFields,
): Effect.fn.Return<string, never, Digest.Digest> {
  const digest = yield* Digest.Digest
  const json = yield* encodePayload(inputHashPayload(input))
  return yield* digest.digestHex(Digest.sha256, textEncoder.encode(json))
})
