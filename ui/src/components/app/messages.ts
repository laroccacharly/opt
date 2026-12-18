import { UiSchema } from "effect/ui"
import { Schema } from "effect"

import { ColumnId, ComparableMetric, ComparisonStatistic, JobScope, JobStatus, SortColumn } from "#shared"
import { ChartRenderer } from "#views/chart/renderer"
import { CompareSide } from "#views/compare/compare-section"

export const AppMessage = UiSchema.TaggedEnum({
  PickedScope: { scope: JobScope },
  ClickedStatus: { status: JobStatus },
  UpdatedInstanceSearch: { value: Schema.String },
  ClickedColumn: { column: SortColumn },
  ClickedJob: { ref: Schema.String },
  ToggledColumnPicker: { open: Schema.Boolean },
  UpdatedColumnSearch: { value: Schema.String },
  CheckedColumn: { column: ColumnId, shown: Schema.Boolean },
  ClickedShowColumns: { columns: Schema.Array(ColumnId) },
  ClickedHideColumns: { columns: Schema.Array(ColumnId) },
  ClickedHideColumn: { column: ColumnId },
  ClickedResetColumns: {},
  PickedChartRenderer: { renderer: ChartRenderer },
  CheckedCompareSweep: { sweepId: Schema.String, picked: Schema.Boolean },
  PickedCompareMetric: { side: CompareSide, metric: ComparableMetric },
  UpdatedCompareSweepOrder: { sweepId: Schema.String, value: Schema.String },
  CheckedCompareStatistic: { statistic: ComparisonStatistic, shown: Schema.Boolean },
  CheckedCompareLogScale: { side: CompareSide, logScale: Schema.Boolean },
  ToggledCompareSettings: { open: Schema.Boolean },
  Ticked: { now: Schema.Finite },
})

export type AppMessage = typeof AppMessage.Type
