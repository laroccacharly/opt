export const DEFAULT_RELATIVE_TOLERANCE = 5e-4

export const relativeError = (actual: number, expected: number): number =>
  Math.abs(actual - expected) / Math.max(1, Math.abs(expected))
