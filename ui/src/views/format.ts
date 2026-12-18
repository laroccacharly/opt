import { DateTime, Match, Option, String } from "effect"

import { CLOSED_GAP_TOLERANCE, type Job, type ValueFormat } from "#shared"

const numberFormat = new Intl.NumberFormat("en-US", { maximumSignificantDigits: 8 })
const integerFormat = new Intl.NumberFormat("en-US")

// Empty cells for values a job does not have.
export const orBlank =
  <A>(format: (value: A) => string) =>
  (value: Option.Option<A>): string =>
    Option.match(value, { onNone: () => "", onSome: format })

export const formatNumber = (value: number): string => numberFormat.format(value)

export const formatInteger = (value: number): string => integerFormat.format(value)

export const formatGap = (value: number): string => {
  if (Math.abs(value) < CLOSED_GAP_TOLERANCE) {
    return "0%"
  }
  return `${(value * 100).toPrecision(3)}%`
}

export const formatSeconds = (value: number): string => {
  if (value < 10) {
    return `${value.toFixed(2)}s`
  }
  if (value < 120) {
    return `${value.toFixed(1)}s`
  }
  return `${Math.floor(value / 60)}m ${Math.round(value % 60)}s`
}

// In the browser's time zone, as 24-hour British dates and times.
const TIME_PARTS = { locale: "en-GB", hour: "numeric", minute: "numeric", second: "numeric", hour12: false } as const
const DATE_TIME_PARTS = { ...TIME_PARTS, year: "numeric", month: "numeric", day: "numeric" } as const

export const formatClock = (iso: string): string => DateTime.formatLocal(DateTime.makeUnsafe(iso), TIME_PARTS)

export const formatDateTime = (iso: string): string => DateTime.formatLocal(DateTime.makeUnsafe(iso), DATE_TIME_PARTS)

export const formatYesNo = (value: boolean): string => {
  if (value) {
    return "yes"
  }
  return "no"
}

// A running job has no runtime yet, so it shows how long it has run.
export const formatRuntime = (job: Job, now: number): string => {
  if (job.status === "running" && Option.isSome(job.startedAt) && now > 0) {
    return formatSeconds(Math.max(0, (now - Date.parse(job.startedAt.value)) / 1000))
  }
  return orBlank(formatSeconds)(job.runtimeSec)
}

export const formatLimit = (seconds: number): string => `${seconds}s`

export const formatEnum = (value: string): string => String.replaceAll(value, "_", " ")

const formatRate = (value: number) => `${(value * 100).toPrecision(3)}%`

// A chart value in its metric's format; averages of whole numbers are not whole, so they read as numbers.
export const formatValue = (format: ValueFormat, value: number): string =>
  Match.value(format).pipe(
    Match.when("count", () => formatInteger(value)),
    Match.when("number", () => formatNumber(value)),
    Match.when("seconds", () => formatSeconds(value)),
    Match.when("gap", () => formatGap(value)),
    Match.when("rate", () => formatRate(value)),
    Match.exhaustive,
  )
