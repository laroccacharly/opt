import { Command } from "effect/ui"
import { Array, Context, Effect, Layer, Option, Record, Schema, SchemaTransformation, Struct } from "effect"
import { KeyValueStore } from "effect/persistence"

import { ColumnId, ComparableMetric, ComparisonStatistic, SweepOrders } from "#shared"
import { CompareSide } from "#views/compare/compare-section"

// Ids a newer or older UI no longer knows are dropped rather than failing the whole choice.
const KnownColumns = Schema.Array(Schema.String).pipe(
  Schema.decodeTo(
    Schema.Array(ColumnId),
    SchemaTransformation.transform({
      decode: (ids: ReadonlyArray<string>): ReadonlyArray<ColumnId> => Array.filter(ids, Schema.is(ColumnId)),
      encode: (ids: ReadonlyArray<ColumnId>): ReadonlyArray<string> => ids,
    }),
  ),
)

// What the UI remembers between visits: flat fields, each kept under its own storage key.
// To remember something new: a field here, then a save where it changes and a read in `initialModel`.
const preferenceFields = {
  columns: KnownColumns,
  compareSweepIds: Schema.Array(Schema.String),
  compareLeftMetric: ComparableMetric,
  compareRightMetric: ComparableMetric,
  compareSweepOrders: SweepOrders,
  compareHiddenStatistics: Schema.Array(ComparisonStatistic),
  compareLogScaleSides: Schema.Array(CompareSide),
  compareSettingsOpen: Schema.Boolean,
}

// Any subset: what one change saves, and what an earlier visit left.
export const Preferences = Schema.Struct(Struct.map(preferenceFields, Schema.optionalKey))

export type Preferences = typeof Preferences.Type

// A stored value that no longer decodes is as good as none, so the model's default applies.
const forgetUnreadable = <S extends Schema.Top>(field: S) =>
  field.pipe(
    Schema.fromJsonString,
    Schema.catchDecoding(() => Effect.succeedNone),
    Schema.optionalKey,
  )

const StoredPreferences = Schema.Struct({
  columns: forgetUnreadable(preferenceFields.columns),
  compareSweepIds: forgetUnreadable(preferenceFields.compareSweepIds),
  compareLeftMetric: forgetUnreadable(preferenceFields.compareLeftMetric),
  compareRightMetric: forgetUnreadable(preferenceFields.compareRightMetric),
  compareSweepOrders: forgetUnreadable(preferenceFields.compareSweepOrders),
  compareHiddenStatistics: forgetUnreadable(preferenceFields.compareHiddenStatistics),
  compareLogScaleSides: forgetUnreadable(preferenceFields.compareLogScaleSides),
  compareSettingsOpen: forgetUnreadable(preferenceFields.compareSettingsOpen),
})

const decodeStored = Schema.decodeUnknownEffect(StoredPreferences)
const encodeStored = Schema.encodeEffect(StoredPreferences)

const preferenceKeys = Struct.keys(preferenceFields)

const storageKeyOf = (key: string) => `opt.${key}`


// The preferences, kept in whatever KeyValueStore the entry point provides.
export class PreferenceStorage extends Context.Service<
  PreferenceStorage,
  {
    readonly load: Effect.Effect<Preferences>
    // Writes only the fields present, leaving the others as they were.
    readonly save: (preferences: Preferences) => Effect.Effect<void>
  }
>()("opt/ui/src/components/app/preferences/PreferenceStorage") {
  static readonly layer = Layer.effect(
    PreferenceStorage,
    Effect.gen(function* () {
      const store = yield* KeyValueStore.KeyValueStore
      const readEntry = (key: string) =>
        store
          .get(storageKeyOf(key))
          .pipe(
            Effect.map((json) =>
              Option.map(Option.fromUndefinedOr(json), (present) => [key, present] as const),
            ),
          )
      const writeEntry = ([key, json]: readonly [string, string]) => store.set(storageKeyOf(key), json)
      const writeEntries = (encoded: Record.ReadonlyRecord<string, string>) =>
        Effect.forEach(Record.toEntries(encoded), writeEntry, { concurrency: 1, discard: true })
      return {
        // An unreadable storage is as good as an empty one: everything falls back to the defaults.
        load: Effect.forEach(preferenceKeys, readEntry, { concurrency: 1 }).pipe(
          Effect.map((entries) => Record.fromEntries(Array.getSomes(entries))),
          Effect.flatMap(decodeStored),
          Effect.orElseSucceed(() => ({})),
        ),
        // A full or blocked storage only loses the choice for the next visit.
        save: (preferences) =>
          encodeStored(preferences).pipe(
            Effect.flatMap(writeEntries),
            Effect.orDie,
          ),
      }
    }),
  )
}

// Silent: the model already holds the preferences, so a finished save has nothing to report.
export class SavePreferences extends Command.Service<SavePreferences>()("app/SavePreferences", {
  args: Preferences.fields,
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const storage = yield* PreferenceStorage
      return (preferences) => storage.save(preferences)
    }),
  )
}
