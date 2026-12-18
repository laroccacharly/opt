import { Struct } from "effect"

import { type WorkerMetrics, emptyMetrics, relativeMetricKeys } from "#shared/metrics"

const workerMetricKeys = ["zeroRatio", "solutionSaved", "solutionSaveSec"] as const

// Every metric except the ones the worker adds after the solve.
export type SolveMetrics = Omit<WorkerMetrics, (typeof workerMetricKeys)[number]>

// A solve's metrics while it runs: each step fills in its own.
export type SolveMetricsDraft = { -readonly [K in keyof SolveMetrics]: SolveMetrics[K] }

export const emptySolveMetrics = (): SolveMetricsDraft => Struct.omit(emptyMetrics, [...workerMetricKeys, ...relativeMetricKeys])
