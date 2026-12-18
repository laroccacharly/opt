import { Array, Match, Option, Order, Record, String } from "effect"

import {
  type ColumnId,
  type ComparableMetric,
  type SweepOrders,
  defaultColumnIds,
} from "#shared"
import type { CompareSide } from "#views/compare/compare-section"
import { AppDef } from "./definition.ts"
import { SavePreferences } from "./preferences.ts"

const toggled = <A>(current: Option.Option<A>, picked: A): Option.Option<A> => {
  if (Option.isSome(current) && current.value === picked) {
    return Option.none()
  }
  return Option.some(picked)
}

const pickedScope = AppDef.update("PickedScope", ($, { scope }) => $.evolve({ scope, expanded: Option.none() }))

const clickedStatus = AppDef.update("ClickedStatus", ($, { status }) =>
  $.evolve({ status: (current) => toggled(current, status) }),
)

const updatedInstanceSearch = AppDef.update("UpdatedInstanceSearch", ($, { value }) =>
  $.evolve({ instance: value }),
)

// A new column starts ascending; the same column flips.
const clickedColumn = AppDef.update("ClickedColumn", ($, { column }) =>
  $.evolve({
    sort: column,
    descending: $.model.sort === column && !$.model.descending,
  }),
)

const clickedJob = AppDef.update("ClickedJob", ($, { ref }) =>
  $.evolve({ expanded: (current) => toggled(current, ref) }),
)

const pickedChartRenderer = AppDef.update("PickedChartRenderer", ($, { renderer }) =>
  $.evolve({ chartRenderer: renderer }),
)

// The list with `item` in it or not, the others kept in place.
const withMember = <A>(current: ReadonlyArray<A>, item: A, included: boolean): ReadonlyArray<A> => {
  const others = Array.filter(current, (other) => other !== item)
  if (included) {
    return [...others, item]
  }
  return others
}

// Kept sorted, so the same pick is the same query whatever order it was made in.
const checkedCompareSweep = AppDef.update("CheckedCompareSweep", ($, { sweepId, picked }) => {
  const compareSweepIds = Array.sort(withMember($.model.compareSweepIds, sweepId, picked), Order.String)
  return $.evolve({ compareSweepIds }).run(SavePreferences.make({ compareSweepIds }))
})

const compareMetricChange = (side: CompareSide, metric: ComparableMetric) =>
  Match.value(side).pipe(
    Match.when("left", () => ({ compareLeftMetric: metric })),
    Match.when("right", () => ({ compareRightMetric: metric })),
    Match.exhaustive,
  )

const pickedCompareMetric = AppDef.update("PickedCompareMetric", ($, { side, metric }) => {
  const change = compareMetricChange(side, metric)
  return $.evolve(change).run(SavePreferences.make(change))
})

// An empty field clears the sweep's order; anything but a whole number leaves it as it was.
const sweepOrdersUpdated = (current: SweepOrders, sweepId: string, value: string): SweepOrders => {
  const trimmed = String.trim(value)
  if (trimmed === "") {
    return Record.remove(current, sweepId)
  }
  const order = Number(trimmed)
  if (!Number.isInteger(order)) {
    return current
  }
  return { ...current, [sweepId]: order }
}

const updatedCompareSweepOrder = AppDef.update("UpdatedCompareSweepOrder", ($, { sweepId, value }) => {
  const compareSweepOrders = sweepOrdersUpdated($.model.compareSweepOrders, sweepId, value)
  return $.evolve({ compareSweepOrders }).run(SavePreferences.make({ compareSweepOrders }))
})

const checkedCompareStatistic = AppDef.update("CheckedCompareStatistic", ($, { statistic, shown }) => {
  const compareHiddenStatistics = withMember($.model.compareHiddenStatistics, statistic, !shown)
  return $.evolve({ compareHiddenStatistics }).run(SavePreferences.make({ compareHiddenStatistics }))
})

const checkedCompareLogScale = AppDef.update("CheckedCompareLogScale", ($, { side, logScale }) => {
  const compareLogScaleSides = withMember($.model.compareLogScaleSides, side, logScale)
  return $.evolve({ compareLogScaleSides }).run(SavePreferences.make({ compareLogScaleSides }))
})

const toggledCompareSettings = AppDef.update("ToggledCompareSettings", ($, { open }) =>
  $.evolve({ compareSettingsOpen: open }).run(SavePreferences.make({ compareSettingsOpen: open })),
)

const ticked = AppDef.update("Ticked", ($, { now }) => $.evolve({ now }))

const withColumns = (current: ReadonlyArray<ColumnId>, added: ReadonlyArray<ColumnId>) => [
  ...current,
  ...Array.filter(added, (column) => !current.includes(column)),
]

const withoutColumns = (current: ReadonlyArray<ColumnId>, removed: ReadonlyArray<ColumnId>) =>
  Array.filter(current, (column) => !removed.includes(column))

const toggledColumnPicker = AppDef.update("ToggledColumnPicker", ($, { open }) =>
  $.evolve({ columnPickerOpen: open }),
)

const updatedColumnSearch = AppDef.update("UpdatedColumnSearch", ($, { value }) =>
  $.evolve({ columnSearch: value }),
)

// Every column change is remembered for the next visit.
const columnsChecked = (current: ReadonlyArray<ColumnId>, column: ColumnId, shown: boolean) => {
  if (shown) {
    return withColumns(current, [column])
  }
  return withoutColumns(current, [column])
}

const checkedColumn = AppDef.update("CheckedColumn", ($, { column, shown }) => {
  const columns = columnsChecked($.model.columns, column, shown)
  return $.evolve({ columns }).run(SavePreferences.make({ columns }))
})

const clickedShowColumns = AppDef.update("ClickedShowColumns", ($, { columns: added }) => {
  const columns = withColumns($.model.columns, added)
  return $.evolve({ columns }).run(SavePreferences.make({ columns }))
})

const clickedHideColumns = AppDef.update("ClickedHideColumns", ($, { columns: removed }) => {
  const columns = withoutColumns($.model.columns, removed)
  return $.evolve({ columns }).run(SavePreferences.make({ columns }))
})

const clickedHideColumn = AppDef.update("ClickedHideColumn", ($, { column }) => {
  const columns = withoutColumns($.model.columns, [column])
  return $.evolve({ columns }).run(SavePreferences.make({ columns }))
})

const clickedResetColumns = AppDef.update("ClickedResetColumns", ($) =>
  $.evolve({ columns: defaultColumnIds, columnSearch: "" }).run(SavePreferences.make({ columns: defaultColumnIds })),
)

// One handler per message: a new message does not compile until it has one here.
export const update = {
  PickedScope: pickedScope,
  ClickedStatus: clickedStatus,
  UpdatedInstanceSearch: updatedInstanceSearch,
  ClickedColumn: clickedColumn,
  ClickedJob: clickedJob,
  ToggledColumnPicker: toggledColumnPicker,
  UpdatedColumnSearch: updatedColumnSearch,
  CheckedColumn: checkedColumn,
  ClickedShowColumns: clickedShowColumns,
  ClickedHideColumns: clickedHideColumns,
  ClickedHideColumn: clickedHideColumn,
  ClickedResetColumns: clickedResetColumns,
  PickedChartRenderer: pickedChartRenderer,
  CheckedCompareSweep: checkedCompareSweep,
  PickedCompareMetric: pickedCompareMetric,
  UpdatedCompareSweepOrder: updatedCompareSweepOrder,
  CheckedCompareStatistic: checkedCompareStatistic,
  CheckedCompareLogScale: checkedCompareLogScale,
  ToggledCompareSettings: toggledCompareSettings,
  Ticked: ticked,
}
