import { Array, Option, Record, Schema, String } from "effect"
import { AsyncResult } from "effect/reactivity"

import { type ComparisonQuery, type JobFilter, JobScope, type JobStatus, type OptRequestError, type SweepOrders, type SweepSummary } from "#shared"
import type { SelectOption } from "#views/select-field"
import type { AppModel } from "./model.ts"

// A select option holds a string, so each scope travels as its JSON.
const ScopeChoice = Schema.fromJsonString(JobScope)

export const scopeChoiceOf = Schema.encodeSync(ScopeChoice)
export const scopeOfChoice = Schema.decodeSync(ScopeChoice)

const statusFilter = (status: Option.Option<JobStatus>): { readonly status?: JobStatus } =>
  Option.match(status, {
    onNone: () => ({}),
    onSome: (value) => ({ status: value }),
  })

const instanceFilter = (instance: string): { readonly instance?: string } => {
  const trimmed = String.trim(instance)
  if (trimmed === "") {
    return {}
  }
  return { instance: trimmed }
}

export const jobFilterOf = (model: AppModel): JobFilter => ({
  ...model.scope,
  ...statusFilter(model.status),
  ...instanceFilter(model.instance),
  sort: model.sort,
  descending: model.descending,
})

// The orders travel only when some sweep has one, so the query stays the same until then.
const ordersOf = (orders: SweepOrders): { readonly orders?: SweepOrders } => {
  if (Record.isEmptyRecord(orders)) {
    return {}
  }
  return { orders }
}

export const comparisonQueryOf = (model: AppModel): ComparisonQuery => ({
  sweepIds: model.compareSweepIds,
  metrics: [model.compareLeftMetric, model.compareRightMetric],
  ...ordersOf(model.compareSweepOrders),
})

const loadedSweepOptions = (
  sweeps: AsyncResult.AsyncResult<ReadonlyArray<SweepSummary>, OptRequestError>,
): ReadonlyArray<SelectOption> => {
  if (!AsyncResult.isSuccess(sweeps)) {
    return []
  }
  return Array.map(sweeps.value, (sweep) => ({
    value: scopeChoiceOf({ scope: "sweep", sweepId: sweep.sweepId }),
    label: sweep.label,
  }))
}

export const scopeOptionsOf = (
  sweeps: AsyncResult.AsyncResult<ReadonlyArray<SweepSummary>, OptRequestError>,
): ReadonlyArray<SelectOption> => [
  { value: scopeChoiceOf({ scope: "latest" }), label: "Latest sweep" },
  { value: scopeChoiceOf({ scope: "all" }), label: "All jobs" },
  ...loadedSweepOptions(sweeps),
]
