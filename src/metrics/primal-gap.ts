import { Array, Equal, Option, Order, pipe, Record } from "effect"

import type { Job } from "#shared/job"
import type { Metrics } from "#shared/metrics"

import { PRIMAL_GAP_ZERO_TOLERANCE } from "../constants.ts"

// What the primal gap needs to know about each job on an instance.
export type InstanceJob = Pick<
  Job,
  | "id"
  | "instance"
  | "status"
  | "relax"
  | "hasSolution"
  | "objectiveValue"
  | "objectiveSense"
  | "bestKnownObjective"
  | "primalGap"
>

export type RelativeMetricsUpdate = Pick<Job, "id"> & Pick<Metrics, "bestKnownObjective" | "primalGap">

const isZero = (value: number): boolean => Math.abs(value) <= PRIMAL_GAP_ZERO_TOLERANCE

// Berthold's primal gap, from 0 to 1 whatever the objective sense: 1 without a solution
// or when the signs differ, so a heuristic that finds nothing never scores better than a poor one.
export const primalGap = (objective: Option.Option<number>, bestKnown: number): number =>
  Option.match(objective, {
    onNone: () => 1,
    onSome: (value) => {
      if (isZero(value) && isZero(bestKnown)) {
        return 0
      }
      if (value * bestKnown < 0) {
        return 1
      }
      return Math.abs(bestKnown - value) / Math.max(Math.abs(bestKnown), Math.abs(value))
    },
  })

// A relaxation's objective is a bound, not a solution, so it neither sets nor gets a primal gap.
const isPrimalRun = (job: InstanceJob): boolean => job.status === "done" && !Option.contains(job.relax, true)

const feasibleObjective = (job: InstanceJob): Option.Option<number> => {
  if (!isPrimalRun(job) || !Option.contains(job.hasSolution, true)) {
    return Option.none()
  }
  return job.objectiveValue
}

const orderForSense = (sense: "minimize" | "maximize"): Order.Order<number> => {
  if (sense === "maximize") {
    return Order.flip(Order.Number)
  }
  return Order.Number
}

// The instance's objective sense when every job that recorded one agrees; none if none did or they disagree.
const instanceSense = (jobs: ReadonlyArray<InstanceJob>): Option.Option<"minimize" | "maximize"> => {
  const senses = pipe(
    jobs,
    Array.map((job) => job.objectiveSense),
    Array.getSomes,
    Array.dedupe,
  )
  const sense = senses[0]
  if (senses.length !== 1 || sense === undefined) {
    return Option.none()
  }
  return Option.some(sense)
}

// The best feasible objective on the instance; none without one, or when its jobs disagree on the sense.
export const bestKnownObjective = (jobs: ReadonlyArray<InstanceJob>): Option.Option<number> =>
  Option.flatMap(instanceSense(jobs), (sense) => {
    const objectives = Array.getSomes(Array.map(jobs, feasibleObjective))
    return Array.head(Array.sort(objectives, orderForSense(sense)))
  })

const primalGapOf = (job: InstanceJob, bestKnown: Option.Option<number>): Option.Option<number> => {
  if (!isPrimalRun(job)) {
    return Option.none()
  }
  return Option.map(bestKnown, (best) => primalGap(feasibleObjective(job), best))
}

const isUnchanged = (job: InstanceJob, update: RelativeMetricsUpdate): boolean =>
  Equal.equals(job.bestKnownObjective, update.bestKnownObjective) && Equal.equals(job.primalGap, update.primalGap)

const changedUpdate = (job: InstanceJob, best: Option.Option<number>): ReadonlyArray<RelativeMetricsUpdate> => {
  const update = { id: job.id, bestKnownObjective: best, primalGap: primalGapOf(job, best) }
  if (isUnchanged(job, update)) {
    return []
  }
  return [update]
}

// Most finished jobs leave the best known objective where it was, so most rows need no write.
const updatesForInstance = (jobs: ReadonlyArray<InstanceJob>): ReadonlyArray<RelativeMetricsUpdate> => {
  const best = bestKnownObjective(jobs)
  return Array.flatMap(jobs, (job) => changedUpdate(job, best))
}

// The best known objective and primal gap of every job whose values moved, each instance on its own.
export const relativeMetricsUpdates = (jobs: ReadonlyArray<InstanceJob>): ReadonlyArray<RelativeMetricsUpdate> =>
  pipe(
    Array.groupBy(jobs, (job) => Option.getOrElse(job.instance, () => "")),
    Record.values,
    Array.flatMap(updatesForInstance),
  )
