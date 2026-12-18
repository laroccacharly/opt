import { Duration } from "effect"

export const DEFAULT_MAX_CORES = 4

// How long a cancelled worker gets to exit before it is killed.
export const WORKER_FORCE_KILL_AFTER = Duration.seconds(2)

// A value within this distance of zero counts as zero.
export const ZERO_TOLERANCE = 1e-4

// An objective within this distance of zero counts as zero in the primal gap.
export const PRIMAL_GAP_ZERO_TOLERANCE = 1e-9

// Relative tolerance when guarding HiGHS's reported objective against c·x + offset of its solution.
export const OBJECTIVE_MISMATCH_TOLERANCE = 1e-4

// Shifted by 1 for every metric, by convention, so values near zero do not drag the mean down.
export const GEOMETRIC_MEAN_SHIFT = 1

export const MIPLIB_BENCHMARK_URL = "https://miplib.zib.de/downloads/benchmark.zip"
export const MIPLIB_SOLUTIONS_URL = "https://miplib.zib.de/downloads/miplib2017.solu"
export const MIPLIB_BENCHMARK_INSTANCE_COUNT = 240
export const MIPLIB_DOWNLOAD_TIMEOUT = Duration.minutes(10)
export const MIPLIB_EXTRACT_TIMEOUT = Duration.minutes(5)
export const MIPLIB_FORCE_KILL_AFTER = Duration.seconds(5)
export const MIPLIB_RETRY_BASE_DELAY = Duration.millis(500)
export const MIPLIB_RETRY_TIMES = 3

export const SERVICE_RESTART_SEC = 5

// Enough of an input hash to tell jobs apart in the CLI's output.
export const INPUT_HASH_DISPLAY_LENGTH = 12

// Model files hashed at once while expanding sweeps; each is read whole into memory.
export const MODEL_HASH_CONCURRENCY = 8
