// Fixed, so the Tailscale mapping, and so the URL, survive restarts.
export const SERVER_PORT = 4780
// The HTTPS port the tailnet reaches the server on; `opt service install` sets the mapping and `opt service url` prints it.
export const TAILSCALE_PORT = 8461
export const SERVER_HOST = "127.0.0.1"

export const DEFAULT_JOB_TIME_LIMIT_SEC = 10
export const MAX_JOB_THREADS = 1024

// Relax-and-fix: the share of the relaxation's zero integer columns fixed to zero, the seed of
// the sample, and how the columns are picked.
export const DEFAULT_FIXING_RATIO = 0.8
export const DEFAULT_SEED = 0
export const DEFAULT_SELECTION = "random"

// HiGHS reports round-off such as 2e-14 for a closed gap.
export const CLOSED_GAP_TOLERANCE = 1e-9

// The sweep that provides each kind of data a heuristic can read, for every instance. To add a
// kind, add an entry and the sweep that produces it.
export const DATA_SOURCES = {
  lp: "miplib-relax",
  incumbent: "miplib-first-feasible",
} as const

export type DataSourceName = keyof typeof DATA_SOURCES
