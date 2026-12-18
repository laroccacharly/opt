# MIPLIB 2017 Full Benchmark Report — 2026-11-28

> Interactive charts & drilldown tables: **[2026-11-28-miplib-benchmark.html](./2026-11-28-miplib-benchmark.html)**

## Executive Summary

We ran the full 240-instance MIPLIB 2017 benchmark suite (`bun run test:miplib:all`, HiGHS `1.16.0`, 4-worker pool × 1 thread/worker, `SOLVE_TIME_LIMIT_SEC = 8`) twice:

1. **Baseline (`JOB_TIME_LIMIT_SEC = 10`):** Passed all assertions with 0 solution mismatches, but hit **28 worker timeouts** (`WorkerTimeoutError`) clustered among larger/harder instances.
2. **Adjusted (`JOB_TIME_LIMIT_SEC = 60`):** Eliminated **all 28 timeouts (`28 → 0`)** for only **+44.8s (+8.8%)** extra wall time (`506.7s → 551.5s`), recovering **+10 new feasible solutions** (`145 → 155 / 240`) with `100%` status and feasibility repeatability across the 212 previously completed instances.

Empirical profiling of the worst offenders with `native/build/bin/highs` overturned our initial assumption that worker timeouts were caused primarily by `.mps.gz` loading or root-LP solves: **20 of the 28 timeouts were driven by HiGHS overshooting its 8s `time_limit` at B&B node 0**, mostly inside **Presolve** (0 LP iterations) and post-root-LP **cut separation / symmetry analysis**.

---

## Run-to-Run Comparison

| Metric | 10s Job Limit (`23-33-14Z`) | 60s Job Limit (`00-40-52Z`) | Delta |
|---|---:|---:|---:|
| Completed instances | 212 / 240 | **240 / 240** | +28 |
| Worker timeouts (`WorkerTimeoutError`) | 28 | **0** | **-28 (-100%)** |
| Non-timeout errors / mismatches | 0 / 0 | 0 / 0 | 0 |
| Proven optimal | 19 (7.9%) | 19 (7.9%) | 0 |
| Proven infeasible | 1 (0.4%) | 1 (0.4%) | 0 |
| `time_limit` — feasible solution | 126 (52.5%) | **136 (56.7%)** | **+10** |
| `time_limit` — no solution | 66 (27.5%) | 84 (35.0%) | +18 |
| Total feasible solutions | 145 / 240 (60.4%) | **155 / 240 (64.6%)** | **+10** |
| Wall time (4 workers) | 506.7s (8m 27s) | 551.5s (9m 12s) | +44.8s (+8.8%) |
| Load time (`load_time_sec`) | med 0.06s · max 1.73s | med 0.08s · max **13.18s** | — |
| Solve time (`runtime_sec`) | med 8.01s · max 9.21s | med 8.01s · max **44.29s** | — |
| MIP gap (finite, non-optimal) | med 20.49% · mean 108.15% | med 22.07% · mean 106.43% | — |

### Repeatability Across the 212 Previously Completed Instances

- **Status match:** `212 / 212` (`100%`)
- **`has_solution` match:** `212 / 212` (`100%`)
- **Bit-identical objective value:** `208 / 212` (`98.1%`)
- **Objective jitter diffs (`4 / 212`):** `leo2`, `neos-3402294-bobin`, `roi2alpha3n4`, and `sp98ar` — all `time_limit` instances showing normal heuristic/clock jitter right at the 8s cutoff (2 improved, 2 regressed slightly).

---

## Solution Quality vs. Reported MIP Gap (60s Run)

Comparing the 136 feasible `time_limit` instances against the MIPLIB 2017 reference file (`miplib2017.solu`):

- **Primal heuristics significantly outpace dual-bound closure:**
  - Median **true relative error** to known optimum: **9.25%**
  - Median **reported HiGHS MIP gap**: **22.07%**
- **19** `time_limit` instances already found the **exact known optimum** (`<= 0.05%` error) and only timed out proving optimality — including two newly recovered instances from the 60s run: `cod105` (`-12` vs `-12`) and `chromaticindex512-7` (`4` vs `4`).
- **34** are within `1%` of the true optimum and **52 (38%)** are within `5%`.
- Two feasible instances (`opm2-z10-s4`, `reblock115`) report `mip_gap = NULL` because HiGHS found the trivial feasible objective `0` against a negative dual bound.
- Across the 8 known-infeasible (`=inf=`) reference instances, HiGHS proved 1 infeasible (`neos859080`, `0.14s`) and returned `time_limit` with `has_solution = false` on the other 7 (0 false feasibles).

---

## Why the 28 Instances Timed Out at 10s

The 60s run gave us exact per-phase measurements (`load_time_sec` from `CLOCK_MONOTONIC` around `Highs_readModel`, and `runtime_sec` from `Highs_getRunTime`) for all 28 instances that had previously been killed at 10s:

1. **HiGHS `time_limit` overshoot dominated, not `.mps.gz` loading:**
   - **20 / 28** exceeded `9s` inside `Highs_run` (11 exceeded `15s`, peaking at `ns1760995` with `44.29s` against an `8s` limit).
   - Only **1 / 28** (`square47`, `77.8 MB` compressed) exceeded `10s` during `Highs_readModel` (`13.18s`); only 3 exceeded `5s` (`square47`, `neos-3402454-bohle` at `9.20s`, `square41` at `6.67s`).
2. **Cutoff sensitivity (remaining timeouts by `JOB_TIME_LIMIT_SEC`):**
   - `10s` → **28** timeouts
   - `15s` → **12** timeouts
   - `20s` → **9** timeouts
   - `30s` → **3** timeouts (`ns1760995`, `eilA101-2`, `neos-662469`)
   - `45s` → **1** timeout (`ns1760995` at `46.04s` wall)
   - `60s` → **0** timeouts
3. **10 new feasible solutions recovered:** Notably `supportcase12` (`7.6%` gap), `hypothyroid-k1` (`7.8%` gap), `cod105` (exact opt `-12`, `50%` gap), and `chromaticindex512-7` (exact opt `4`, `100%` gap).

---

## Profiling HiGHS Overshoots: Presolve & Root Analysis, Not Root LP

Across all 240 instances in the 60s run, **34 / 34 (`100%`)** of instances with `runtime_sec > 8.5s` had **`mip_node_count == 0`** — confirming HiGHS respects `time_limit` reliably once branching starts, and every large overshoot occurs before node 1.

However, `nodes == 0` alone does **not** isolate the root LP. Running `native/build/bin/highs --time_limit 8 --threads 1` with verbose logging on the top 6 overshooters showed **none of the 6 were stuck in the root LP**:

| Instance | Total Runtime | Presolve | Solve | LP Iters | Cuts / Confl. | Observed Bottleneck |
|---|---:|---:|---:|---:|---|---|
| `ns1760995` | `41.32s` | **`41.27s`** | `0.04s` | **`0`** | `0 / 0` | Presolve (reducing 615k → 26k rows without polling `time_limit`) |
| `neos-662469` | `29.96s` | `0.93s` | **`29.04s`** | `5,098` | `367 / 216` | Root cut separation & conflict analysis (root LP finished at `1.7s`) |
| `eilA101-2` | `29.75s` | **`29.72s`** | `0.03s` | **`0`** | `0 / 0` | Presolve (65.8k binary cols × 959k nz; not reduced) |
| `chromaticindex1024-7` | `15.45s` | **`15.44s`** | `0.01s` | **`0`** | `0 / 0` | Presolve (67k rows × 73k binary cols; not reduced) |
| `cod105` | `15.36s` | `0.76s` | **`14.60s`** | `4,090` | `0 / 0` | Post-root-LP symmetry/clique analysis (root LP finished at `5.9s`, then +9.5s with 0 LP iters) |
| `ex10` | `12.82s` | **`12.79s`** | `0.03s` | **`0`** | `0 / 0` | Presolve (69k rows × 1.16M nz) |

---

## Architectural Decision & Next Options

We evaluated splitting `native/opt_bridge.c` into stateful opaque `OptModel*` FFI handles plus a 2-phase NDJSON worker protocol to apply separate Effect timeouts to loading vs. solving, and decided **against** it for now:

- HiGHS already excludes `Highs_readModel` from `Highs::run`'s `time_limit` clock (`native/opt_bridge.c` applies `time_limit` after `Highs_readModel`).
- Because `bun:ffi` is synchronous, in-process `Effect.timeout` cannot interrupt C; hard preemption still lives at the OS subprocess boundary (`src/worker/process.ts`).
- Raising `JOB_TIME_LIMIT_SEC` from `10` to `60` in `tests/miplib/miplib-all.suite.ts` cleared all 28 timeouts cleanly while keeping `native/opt_bridge.c` stateless and `src/worker/process.ts` unchanged.

### Lightweight Future Improvements (If Needed Later)

1. **Derived job deadline + HiGHS native cooperative load timeout:** HiGHS's free-format MPS reader (`FilereaderMps.cpp:30`) already honors `options.time_limit` while streaming `.mps.gz` files. If we ever want an explicit `loadTimeLimitSec`, we can set `time_limit = load_limit` around `Highs_readModel`, reset `time_limit = solve_limit` before `Highs_run`, and derive the outer kill timeout as `loadTimeLimitSec + timeLimitSec + grace` — no stateful handles or IPC changes needed.
2. **Track LP iterations in SQLite:** Reading `simplex_iteration_count` + `ipm_iteration_count` in `opt_bridge.c` would immediately separate presolve overshoots (`nodes == 0 && lp_iters == 0`) from post-LP root overshoots across full sweeps.
