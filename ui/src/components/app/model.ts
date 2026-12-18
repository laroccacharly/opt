import { Option, Schema } from "effect"

import {
  ColumnId,
  ComparableMetric,
  ComparisonStatistic,
  JobScope,
  JobStatus,
  SortColumn,
  SweepOrders,
  defaultColumnIds,
} from "#shared"
import { ChartRenderer } from "#views/chart/renderer"
import { CompareSide } from "#views/compare/compare-section"
import { Preferences } from "./preferences.ts"

export const AppModel = Schema.Struct({
  scope: JobScope,
  status: Schema.Option(JobStatus),
  instance: Schema.String,
  sort: SortColumn,
  descending: Schema.Boolean,
  expanded: Schema.Option(Schema.String),
  columns: Schema.Array(ColumnId),
  columnPickerOpen: Schema.Boolean,
  columnSearch: Schema.String,
  chartRenderer: ChartRenderer,
  // The sweeps to compare, in alphabetical order, and the metric each comparison chart averages.
  compareSweepIds: Schema.Array(Schema.String),
  compareLeftMetric: ComparableMetric,
  compareRightMetric: ComparableMetric,
  // Where sweeps sit on the comparison charts, for those given a place.
  compareSweepOrders: SweepOrders,
  // Hidden rather than shown, so a statistic added later shows by default.
  compareHiddenStatistics: Schema.Array(ComparisonStatistic),
  // The comparison charts drawn on a shifted log scale, log(1 + v).
  compareLogScaleSides: Schema.Array(CompareSide),
  // Whether the sweep and statistic pickers under the comparison charts show.
  compareSettingsOpen: Schema.Boolean,
  // Last tick of the clock, for how long running jobs have run.
  now: Schema.Finite,
})

export type AppModel = typeof AppModel.Type

export const AppProps = Schema.Struct({
  // What an earlier visit picked; anything absent takes its default.
  saved: Preferences,
})

export type AppProps = typeof AppProps.Type

export const initialModel = ({ props: { saved } }: { readonly props: AppProps }): AppModel => ({
  scope: { scope: "latest" },
  status: Option.none(),
  instance: "",
  sort: "id",
  descending: true,
  expanded: Option.none(),
  columns: saved.columns ?? defaultColumnIds,
  columnPickerOpen: false,
  columnSearch: "",
  chartRenderer: "tanstack",
  compareSweepIds: saved.compareSweepIds ?? [],
  compareLeftMetric: saved.compareLeftMetric ?? "runtimeSec",
  compareRightMetric: saved.compareRightMetric ?? "mipGap",
  compareSweepOrders: saved.compareSweepOrders ?? {},
  compareHiddenStatistics: saved.compareHiddenStatistics ?? [],
  compareLogScaleSides: saved.compareLogScaleSides ?? [],
  compareSettingsOpen: saved.compareSettingsOpen ?? false,
  now: 0,
})
