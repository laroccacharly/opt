import { Option } from "effect"
import { AsyncResult } from "effect/reactivity"

import type { OptRequestError } from "#shared"
import { ColumnPicker } from "#views/column-picker"
import { shownColumnsOf } from "#views/job-columns"
import { CompareSection } from "#views/compare/compare-section"
import { HistogramCharts } from "#views/histogram/histogram-charts"
import { JobsTable } from "#views/jobs-table"
import { Masthead } from "#views/masthead"
import { Notice, OfflineNotice } from "#views/notice"
import { SearchField } from "#views/search-field"
import { SelectField } from "#views/select-field"
import { ServerConnecting, ServerOffline, ServerOnline } from "#views/server-line"
import { StatusBar, StatusBarLoading } from "#views/status-bar"
import { SweepTimes } from "#views/sweep-times"
import { AppDef } from "./definition.ts"
import { scopeChoiceOf, scopeOfChoice, scopeOptionsOf } from "./filter.ts"
import { AppMessage } from "./messages.ts"
import type { AppModel } from "./model.ts"

// Each piece reads the model and queries, and hands plain data and messages to a view.

const ServerLine = AppDef.fragment((h) =>
  AsyncResult.match(h.queries.health, {
    onInitial: () => ServerConnecting(h),
    onFailure: () => ServerOffline(h),
    onSuccess: ({ value }) =>
      ServerOnline(h, { running: value.counts.running, queued: value.counts.queued, cores: value.maxCores }),
  }),
)

const Controls = AppDef.fragment((h, model: AppModel) =>
  h.div.class("controls").children(
    SelectField(h, {
      label: "Sweep",
      value: scopeChoiceOf(model.scope),
      options: scopeOptionsOf(h.queries.sweeps),
      onChange: (value) => AppMessage.PickedScope({ scope: scopeOfChoice(value) }),
    }),
    SearchField(h, {
      label: "Instance",
      placeholder: "Filter by name",
      value: model.instance,
      onInput: (value) => AppMessage.UpdatedInstanceSearch({ value }),
    }),
    ColumnPicker(h, {
      shown: model.columns,
      open: model.columnPickerOpen,
      search: model.columnSearch,
      onToggleOpen: (open) => AppMessage.ToggledColumnPicker({ open }),
      onSearch: (value) => AppMessage.UpdatedColumnSearch({ value }),
      onSetColumn: (column, shown) => AppMessage.CheckedColumn({ column, shown }),
      onShowColumns: (columns) => AppMessage.ClickedShowColumns({ columns }),
      onHideColumns: (columns) => AppMessage.ClickedHideColumns({ columns }),
      onReset: () => AppMessage.ClickedResetColumns(),
    }),
  ),
)

const SelectedSweepTimes = AppDef.fragment((h) => {
  if (!AsyncResult.isSuccess(h.queries.jobs)) {
    return false as const
  }
  return Option.match(h.queries.jobs.value.sweep, {
    onNone: () => false as const,
    onSome: (sweep) => SweepTimes(h, sweep),
  })
})

const StatusFilter = AppDef.fragment((h, model: AppModel) =>
  AsyncResult.match(h.queries.jobs, {
    onInitial: () => StatusBarLoading(h),
    onFailure: () => false as const,
    onSuccess: ({ value }) =>
      StatusBar(h, {
        counts: value.counts,
        active: model.status,
        onPick: (status) => AppMessage.ClickedStatus({ status }),
      }),
  }),
)

const Charts = AppDef.fragment((h, model: AppModel) => {
  if (!AsyncResult.isSuccess(h.queries.histograms)) {
    return false as const
  }
  return HistogramCharts(h, {
    histograms: h.queries.histograms.value,
    renderer: model.chartRenderer,
    onPickRenderer: (renderer) => AppMessage.PickedChartRenderer({ renderer }),
  })
})

const successOrNone = <A>(result: AsyncResult.AsyncResult<A, OptRequestError>): Option.Option<A> => {
  if (!AsyncResult.isSuccess(result)) {
    return Option.none()
  }
  return Option.some(result.value)
}

const Compare = AppDef.fragment((h, model: AppModel) =>
  CompareSection(h, {
    sweeps: h.queries.sweeps.pipe(
      successOrNone,
      Option.getOrElse(() => []),
    ),
    picked: model.compareSweepIds,
    orders: model.compareSweepOrders,
    hiddenStatistics: model.compareHiddenStatistics,
    logScaleSides: model.compareLogScaleSides,
    leftMetric: model.compareLeftMetric,
    rightMetric: model.compareRightMetric,
    comparisons: successOrNone(h.queries.comparisons),
    renderer: model.chartRenderer,
    settingsOpen: model.compareSettingsOpen,
    onCheckSweep: (sweepId, picked) => AppMessage.CheckedCompareSweep({ sweepId, picked }),
    onPickMetric: (side, metric) => AppMessage.PickedCompareMetric({ side, metric }),
    onUpdateOrder: (sweepId, value) => AppMessage.UpdatedCompareSweepOrder({ sweepId, value }),
    onCheckStatistic: (statistic, shown) => AppMessage.CheckedCompareStatistic({ statistic, shown }),
    onCheckLogScale: (side, logScale) => AppMessage.CheckedCompareLogScale({ side, logScale }),
    onToggleSettings: (open) => AppMessage.ToggledCompareSettings({ open }),
  }),
)

const Jobs = AppDef.fragment((h, model: AppModel) =>
  AsyncResult.match(h.queries.jobs, {
    onInitial: () => Notice(h, "Loading jobs…"),
    onFailure: () => OfflineNotice(h, "Could not load jobs from the server."),
    onSuccess: ({ value }) =>
      JobsTable(h, {
        jobs: value.jobs,
        columns: shownColumnsOf(model.columns),
        sort: model.sort,
        descending: model.descending,
        expanded: model.expanded,
        now: model.now,
        onSort: (column) => AppMessage.ClickedColumn({ column }),
        onToggle: (ref) => AppMessage.ClickedJob({ ref }),
        onHide: (column) => AppMessage.ClickedHideColumn({ column }),
      }),
  }),
)

export const appView = AppDef.view((h, model) =>
  h.main.class("app").children(
    Masthead(h, [ServerLine(h)]),
    Compare(h, model),
    Controls(h, model),
    SelectedSweepTimes(h),
    StatusFilter(h, model),
    Charts(h, model),
    Jobs(h, model),
  ),
)
