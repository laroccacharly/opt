import { Match, Number } from "effect"

import { TOOLTIP_ANCHOR_GAP, TOOLTIP_EDGE_MARGIN } from "../../constants.ts"

type TooltipPlacement = "top" | "bottom" | "right" | "left"

export interface Point {
  readonly x: number
  readonly y: number
}

interface BoxSize {
  readonly width: number
  readonly height: number
}

interface PlacedTooltip {
  readonly left: number
  readonly top: number
  readonly placement: TooltipPlacement
}

// Same preference order as TanStack Charts' tooltip placement.
const FALLBACK_PLACEMENTS: ReadonlyArray<TooltipPlacement> = ["bottom", "right", "left"]

const candidateAt = (placement: TooltipPlacement, anchor: Point, tip: BoxSize): PlacedTooltip =>
  Match.value(placement).pipe(
    Match.when("top", () => ({
      placement,
      left: anchor.x - tip.width / 2,
      top: anchor.y - tip.height - TOOLTIP_ANCHOR_GAP,
    })),
    Match.when("bottom", () => ({
      placement,
      left: anchor.x - tip.width / 2,
      top: anchor.y + TOOLTIP_ANCHOR_GAP,
    })),
    Match.when("right", () => ({
      placement,
      left: anchor.x + TOOLTIP_ANCHOR_GAP,
      top: anchor.y - tip.height / 2,
    })),
    Match.when("left", () => ({
      placement,
      left: anchor.x - tip.width - TOOLTIP_ANCHOR_GAP,
      top: anchor.y - tip.height / 2,
    })),
    Match.exhaustive,
  )

const overflowOf = (candidate: PlacedTooltip, tip: BoxSize, bounds: BoxSize) =>
  Math.max(0, TOOLTIP_EDGE_MARGIN - candidate.left) +
  Math.max(0, candidate.left + tip.width + TOOLTIP_EDGE_MARGIN - bounds.width) +
  Math.max(0, TOOLTIP_EDGE_MARGIN - candidate.top) +
  Math.max(0, candidate.top + tip.height + TOOLTIP_EDGE_MARGIN - bounds.height)

const clamp = (value: number, min: number, max: number) => Number.clamp(value, { minimum: min, maximum: max })

const bestCandidate = (anchor: Point, tip: BoxSize, bounds: BoxSize): PlacedTooltip => {
  let best = candidateAt("top", anchor, tip)
  let bestOverflow = overflowOf(best, tip, bounds)
  if (bestOverflow === 0) {
    return best
  }
  for (const placement of FALLBACK_PLACEMENTS) {
    const candidate = candidateAt(placement, anchor, tip)
    const overflow = overflowOf(candidate, tip, bounds)
    if (overflow === 0) {
      return candidate
    }
    if (overflow < bestOverflow) {
      best = candidate
      bestOverflow = overflow
    }
  }
  return best
}

// Picks the first side that fits inside the chart box, or the least-clipped one, then clamps inside the margin.
export const placeTooltip = (anchor: Point, tip: BoxSize, bounds: BoxSize): PlacedTooltip => {
  const chosen = bestCandidate(anchor, tip, bounds)
  const maxLeft = Math.max(TOOLTIP_EDGE_MARGIN, bounds.width - TOOLTIP_EDGE_MARGIN - tip.width)
  const maxTop = Math.max(TOOLTIP_EDGE_MARGIN, bounds.height - TOOLTIP_EDGE_MARGIN - tip.height)
  return {
    placement: chosen.placement,
    left: clamp(chosen.left, TOOLTIP_EDGE_MARGIN, maxLeft),
    top: clamp(chosen.top, TOOLTIP_EDGE_MARGIN, maxTop),
  }
}
