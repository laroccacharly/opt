import { Effect, Latch } from "effect"

import { isSourceSweep } from "#shared/data-sources"
import type { DecodedJobRequest } from "#shared/job"

// Phase 1 jobs (source sweeps) produce what phase 2 jobs read, so the pool holds every phase 2
// job back while any phase 1 job is queued or running.
export interface PhaseGate {
  // Counts a phase 1 job from launch until `leave`.
  readonly enter: Effect.Effect<void>
  readonly leave: Effect.Effect<void>
  readonly awaitIdle: Effect.Effect<void>
  readonly isIdle: Effect.Effect<boolean>
}

export const isPhase1Job = (request: DecodedJobRequest): boolean =>
  request.sweepId !== undefined && isSourceSweep(request.sweepId)

export const makePhaseGate: Effect.Effect<PhaseGate> = Effect.gen(function* () {
  const idle = yield* Latch.make(true)
  let pending = 0
  return {
    enter: Effect.sync(() => {
      pending += 1
      idle.closeUnsafe()
    }),
    leave: Effect.sync(() => {
      pending -= 1
      if (pending === 0) {
        idle.openUnsafe()
      }
    }),
    awaitIdle: idle.await,
    isIdle: Effect.sync(() => pending === 0),
  }
})
