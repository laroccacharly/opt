# MIPLIB 2017 Sweeps Report — 2026-12-03

Focus: **Latest features from Dec 2–3, 2026** — deterministic `lp-rank` column selection (`60fc497`), LP reduced costs in Parquet solution files (`60fc497`), declarative sweep dependencies & parent LP reuse (`075ac9b`), and relative metrics / Berthold primal gap (`745ec54`, `9009f5f`).

---

## Executive Summary

All five declared sweeps in [`opt.sweeps.ts`](../../opt.sweeps.ts) completed cleanly in two dependency phases on 4 cores (HiGHS `1.16.0`, `threads=1`, `timeLimitSec=8`, `jobTimeLimitSec=60`):

1. **Phase 1 — `miplib-relax` (v3, 240 jobs):** Finished in **3m 15s** wall time (606.4 CPU-sec; 190 optimal, 50 `time_limit`, 0 errors). Saving `reduced_cost` alongside `value` added **+0.2 ms** mean save time (`17.4 → 17.6 ms`) and **+36%** total Parquet storage (`21.1 → 28.7 MB`, median **1.15×** per file) with **0** reduced-cost errors downstream.
2. **Phase 2 — `miplib-relax-and-fix` (720 jobs, 3 seeds) & `miplib-relax-and-fix-lp-rank` (240 jobs):** Finished in **15m 29s** wall time combined (`11m 52s` random + `3m 44s` `lp-rank`, slight overlap at transition). Every single failure (150 in `random`, 50 in `lp-rank`) was an expected fast-fail `ParentJobNoSolutionError` on the 50 instances whose parent LP timed out.
3. **Deterministic `lp-rank` vs. Seeded `random` (190 parent-solved instances):**
   - **Dead-even single-run win-loss**, **better quality when feasible**, and **significantly faster**: `lp-rank` is `51.0–53.0` on average vs. a single random seed (and **44.3–42.0 ahead** when both find a feasible solution), achieves a lower median active primal gap among feasible solutions (**0.75%** vs. **1.46%**), hits more exact MIPLIB reference optima (**16** vs. **12** for `seed=0`, matching **17** for best-of-3), and cuts median runtime nearly in half (**1.83s** vs. **3.25s** for `random`, **8.01s** for `baseline`).
   - **Trade-off — tighter fixing raises restricted-MIP infeasibility:** `lp-rank` produces **65** infeasible restricted MIPs vs. **56** per random seed (`+9`, or `+4.7pp`), which pushes its all-190 mean active primal gap slightly above random (`0.3409` vs. `0.3194`, since no-solution scores `1.0`).
   - **High complementarity & portfolio impact:** Combining `baseline` + `random` + `lp-rank` raises feasible MIPLIB coverage from **155 → 173 / 240 (+18 instances, +7.5pp)** and exact MIPLIB reference optima from **36 → 45 (+9)**. `lp-rank` is **strictly the best method on 20 instances** (beating baseline and all 3 random seeds), including **3 instances (`co-100`, `momentum1`, `neos-4722843-widden`) where neither baseline nor any random seed found a feasible solution**.
4. **Sweep Dependencies (`dependsOn`):** Caching `miplib-relax` once and reusing it across 4 child runs saved **2,425.6 CPU-sec** of repeated LP solves (**1,819.2 CPU-sec** net after paying the parent once, ~7.6 min wall time on 4 cores), while keeping child presolve overhead under **10 ms** (`5.9 ms` random, `9.6 ms` `lp-rank`).
5. **Bug / Edge-Case Finding in Live Relative Metrics (`primal_gap`):** Although `opt metrics refresh` verified zero drift (`0 jobs changed` across 242 instances), **only 3 of 173 feasible instances** currently have `best_known_objective` and `primal_gap` populated in SQLite! Because `miplib` baseline (and 720 orphaned `miplib-relax-and-fix` v2 rows) ran before `745ec54` added `objective_sense`, their `objective_sense` is `NULL`; `bestKnownObjective()` (`src/metrics/primal-gap.ts`) treats `[null, "minimize"]` as a sense disagreement and returns `null`. All primal-gap analytics below were computed cleanly over the active sweeps (`minimize` across all 240 MIPLIB instances).

---

## 1. Execution Summary & Wall-Clock Performance

| Sweep | Role | Version | Total | Done | Failed | Feasible | Optimal | Infeasible | `time_limit` (sol / no-sol) | Wall Time (4 cores) |
|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| `toy-example` | sanity | `v2` | 4 | 4 | 0 | 4 | 4 | 0 | 0 / 0 | *(cached)* |
| `miplib` | baseline | `v2` | 240 | 240 | 0 | **155** (64.6%) | 19 | 1 | 136 / 84 | *(cached)* |
| `miplib-relax` | parent LP | `v3` | 240 | 240 | 0 | **190** (79.2%) | 190 | 0 | 0 / 50 | **3m 15s** (194.7s) |
| `miplib-relax-and-fix` | random (3 seeds) | `v2` (on `v3`) | 720 | 570 | 150 | **364** (50.6% / 63.9% done) | 163 | 168 | 201 / 38 | **11m 52s** (711.6s) |
| `miplib-relax-and-fix-lp-rank` | `lp-rank` | `v2` (on `v3`) | 240 | 190 | 50 | **117** (48.8% / 61.6% done) | 54 | 65 | 63 / 8 | **3m 44s** (224.5s) |

> **Note on orphaned jobs:** Bumping `relaxVersion` from `v2` → `v3` left **960 orphaned v2 jobs** (`240` in `miplib-relax`, `720` in `miplib-relax-and-fix`) in SQLite. None of them beat any active job's objective, and this report filters strictly to active jobs. To clean up UI sweep comparisons, run `bun run opt sweep prune --yes`.

---

## 2. Feature Spotlight: Deterministic `lp-rank` Selection (`60fc497`)

`lp-rank` sorts zero-valued integer columns (`|x| ≤ 1e-9`) by `|x|` ascending, then `|reduced cost|` descending, then column index, and fixes the top `round(0.8 × num_zero)` columns to zero.

### 2.1 Aggregate Comparison on the 190 Parent-Solved Instances

Restricting to the 190 instances where `miplib-relax` v3 produced a solution isolates heuristic behavior from parent LP timeouts:

| Metric (190 parent-solved instances) | `miplib` baseline | `lp-rank` (1 run) | `random` seed=0 (1 run) | `random` avg/seed | `random` best-of-3 (3 runs) |
|---|---:|---:|---:|---:|---:|
| Feasible solutions | **140** (73.7%) | 117 (61.6%) | 122 (64.2%) | 121.3 (63.9%) | 125 (65.8%) |
| Proven optimal (restricted MIP for R&F) | 18 | **54** | 53 | 54.3 | — |
| Proven infeasible (restricted MIP) | 1 | **65** (34.2%) | 56 (29.5%) | 56.0 (29.5%) | 52 (all 3 infeas.) |
| `time_limit` without solution | 31 | **8** (4.2%) | 12 (6.3%) | 12.7 (6.7%) | — |
| Active primal gap — mean (158 w/ BKO) | **0.1734** | 0.3409 | 0.3247 | 0.3194 | 0.2729 |
| Active primal gap — median (158 w/ BKO) | **0.0000** | 0.0513 | 0.0379 | 0.0421 | — |
| Active primal gap — feasible only (mean / med) | **0.0606 / 0.0000** | **0.1099 / 0.0075** | 0.1255 / 0.0142 | 0.1138 / 0.0146 | — |
| MIPLIB-ref primal gap — mean (all 186 w/ ref) | **0.3939** | 0.5020 | 0.4897 | 0.4831 | 0.4531 |
| Exact MIPLIB optimum (`≤ 0.01%` gap, all 240) | **36** | **16** | 12 | — | 17 |
| Within `1%` / `5%` of MIPLIB opt (all 240) | **54 / 72** | **34 / 55** | 32 / 55 | — | 36 / 61 |
| Solve runtime — mean / median | 8.08s / 8.01s | **3.78s / 1.83s** | 4.19s / 3.77s | 4.18s / 3.25s | — |
| Presolve hook time — mean / median / max | — | 9.6 / 3.8 / 110.0 ms | 5.9 / 3.5 / 47.0 ms | 5.9 / 3.3 / 49.3 ms | — |

### 2.2 Head-to-Head Matchups (190 Parent-Solved Instances)

| Matchup (A vs B) | A Wins (sole feas. + better obj.) | B Wins (sole feas. + better obj.) | Ties (equal obj.) | Both No Sol. |
|---|---:|---:|---:|---:|
| `lp-rank` vs `random (seed=0)` | **53** (7 + **46**) | 52 (12 + 40) | 24 | 61 |
| `lp-rank` vs `random (seed=1)` | 47 (7 + 40) | **56** (11 + 45) | 25 | 62 |
| `lp-rank` vs `random (seed=2)` | **53** (6 + **47**) | 51 (10 + 41) | 23 | 63 |
| `lp-rank` vs `random (best-of-3)` | 35 (6 + 29) | **70** (14 + 56) | 26 | 59 |
| `lp-rank` vs `baseline` | 44 (11 + 33) | **87** (34 + 53) | 20 | 39 |
| `random (seed=0)` vs `baseline` | 43 (15 + 28) | **91** (33 + 58) | 21 | 35 |
| `random (best-of-3)` vs `baseline` | 57 (15 + 42) | **77** (30 + 47) | 21 | 35 |

Key takeaways:
- **1-for-1 against random:** `lp-rank` ties a single random seed overall (`51.0` vs `53.0` wins across the 3 seeds), **outperforms random when both are feasible (`44.3` vs `42.0` wins; median gap `0.75%` vs `1.46%`)**, and runs **faster on 68 / 110 (61.8%)** shared feasible instances (`1.83s` vs `3.77s` median runtime).
- **Why `lp-rank` has +9 more infeasible restricted MIPs (65 vs 56):** Fixing variables with the largest `|reduced cost|` aggressively locks down the LP's most expensive-to-move zero columns. That produces a much tighter subproblem: HiGHS hits only **8** no-solution timeouts (vs 12–13 for random) and finishes faster, at the cost of over-constraining **13** instances where none of the 3 random seeds went infeasible (e.g., `csched007`, `csched008`, `drayage-100-23`, `drayage-25-23`, `irp`, `n2seq36q`, `neos-2746589-doon`, `supportcase33`). Conversely, **`lp-rank` stayed feasible on 6 instances where ALL 3 random seeds were infeasible** (`co-100`, `comp07-2idx`, `graph20-20-1rand`, `momentum1`, `mushroom-best`, `neos-4722843-widden`).
- **Random seed variance:** Across the 3 seeds on 190 instances, 167 had the same solve status across all 3 seeds, 7 switched between feasible and infeasible/timeout, and the mean primal-gap spread (`max − min`) across seeds was **0.114** (p90: **0.298**).

### 2.3 Standout `lp-rank` Wins (Strictly Best Across All Sweeps)

`lp-rank` strictly beat **both** `baseline` and **all 3** `random` seeds on **20 instances** (and tied/set the best-known objective on **44** instances vs **34** for `random seed=0`):

| Instance | `lp-rank` Obj (Time) | `baseline` Obj | `random` Best-of-3 | MIPLIB Ref Opt | `lp-rank` Ref Gap |
|---|---:|---:|---:|---:|---:|
| **`cbs-cta`** | **`0.00`** (2.13s*) | 331,205.06 | 6,662.38 | `0` | **0.00%** (exact!) |
| **`momentum1`** | **`109,182.69`** (8.00s) | — | — | `109,143.49` | **0.04%** |
| **`neos-4722843-widden`** | **`25,898.25`** (0.26s*) | — | — | `25,009.66` | **3.43%** |
| **`co-100`** | **`6,248,131.47`** (8.06s) | — | — | `2,639,942.06` | 57.75% |
| **`reblock115`** | **`-13,382.02`** (8.66s) | `0.00` | `0.00` | `-36,800,603.23` | 99.96% |
| **`var-smallemery-m6j6`** | **`-145.84`** (8.01s) | — | `-142.75` | `-149.38` | **2.36%** |
| **`comp07-2idx`** | **`23.00`** (8.03s) | `101.00` | — | `6` | 73.91% |
| **`roi2alpha3n4`** | **`-51.39`** (2.61s*) | `-20.76` | `-46.85` | `-63.21` | 18.69% |
| **`sp98ar`** | **`541,686,188`** (8.00s) | `983,273,664` | `546,175,320` | `529,740,623` | **2.21%** |
| **`air05`** | **`26,374.00`** (8.00s) | `26,402.00` | `27,666.00` | `26,374` | **0.00%** (exact!) |
| **`swath3`** | **`397.76`** (8.01s) | `404.80` | `403.49` | `397.76` | **0.00%** (exact!) |
| **`neos-1171448`** | **`-309.00`** (5.33s*) | `-308.00` | `-308.25` | `-309` | **0.00%** (exact!) |
| **`fast0507`** | **`175.00`** (8.00s) | `177.00` | `177.00` | `174` | **0.57%** |
| **`leo2`** | **`417,889,064`** (8.02s) | `444,725,674` | `435,898,174` | `404,077,441` | **3.31%** |

*(Asterisk `*` denotes restricted MIP proven optimal.)*

### 2.4 Portfolio Impact Across All 240 MIPLIB Instances

| Method / Portfolio | Feasible / 240 | Sets/Ties Active BKO | Strictly Best | Exact MIPLIB Opt (`≤ 0.01%`) | Within `1%` / `5%` of MIPLIB Opt |
|---|---:|---:|---:|---:|---:|
| `miplib` baseline | 155 (64.6%) | 109 | 86 | 36 | 54 / 72 |
| `miplib-relax-and-fix` (`seed=0`) | 122 (50.8%) | 34 | — | 12 | 32 / 55 |
| `miplib-relax-and-fix-lp-rank` | 117 (48.8%) | 44 | **20** | 16 | 34 / 55 |
| `miplib-relax-and-fix` (best-of-3) | 125 (52.1%) | 63 | 39 | 17 | 36 / 61 |
| **Combined Portfolio (all active)** | **173 (72.1%)** | **173** | — | **45 (+9)** | **67 (+13) / 94 (+22)** |

Relax-and-fix (`random` or `lp-rank`) strictly beats `baseline` on **63 / 240 instances (26.3%)** and recovers **+18 feasible instances** where `baseline` found no solution within 8s.

---

## 3. Feature Spotlight: LP Reduced Costs in Solution Files (`60fc497`)

Comparing `miplib-relax` **v3** (writes `value` + `reduced_cost` Parquet columns) against orphaned **v2** (`value` only):

| Metric | `miplib-relax` v2 (`value` only) | `miplib-relax` v3 (`value` + `reduced_cost`) | Delta |
|---|---:|---:|---:|
| LP optimal / saved solutions | 191 / 240 | 190 / 240 | -1 (`uccase9` jitter: `7.42s → 8.00s` TL) |
| `solution_save_sec` mean / median / p90 | 17.4 / 13.2 / 28.1 ms | 17.6 / 12.3 / 30.6 ms | **+0.2 ms (+1.0%)** |
| Total save time across all files | 3.32 s | 3.34 s | +0.02 s |
| Total Parquet size on disk | 21.14 MB (191 files) | 28.68 MB (190 files) | **+7.54 MB (+35.6%)** |
| Per-file size ratio (v3 / v2, 190 matched) | 1.00× | mean **1.42×** · median **1.15×** · p90 **2.45×** · max 2.99× | — |
| Downstream reduced-cost errors (`lp-rank`) | — | **0** (`ParentJobNoReducedCostsError`: 0) | Clean |

Parquet compression keeps the storage cost modest (+15% median per file, +7.5 MB total for the entire MIPLIB benchmark) with negligible serialization overhead.

---

## 4. Feature Spotlight: Sweep Dependencies & Parent Reuse (`075ac9b`)

- **LP compute saved:** Solving `miplib-relax` v3 once took **606.4 CPU-sec** (`194.7s` wall on 4 cores). Reusing it across 4 child runs (`3× random` + `1× lp-rank`) avoided **2,425.6 CPU-sec** of redundant LP solves — a net savings of **1,819.2 CPU-sec (~30.3 CPU-min, or ~7.6 min wall time on 4 cores)**, including skipping `50 × 4 × 8s = 1,600 CPU-sec` on instances where the LP itself timed out.
- **Negligible child presolve overhead:** Reading the parent's Parquet vectors + selecting + fixing columns (`presolve_time_sec`) took **5.9 ms** mean (`3.3 ms` med, `49.3 ms` max) for `random` and **9.6 ms** mean (`3.8 ms` med, `110.0 ms` max) for `lp-rank` — only **+3.7 ms** mean cost to sort up to 235,707 zero-valued integer columns by `(|x|, -|rc|, idx)`.
- **Parent LP timeout bottleneck:** The 50 instances where `miplib-relax` timed out at 8s account for 100% of child failures (`ParentJobNoSolutionError`). Notably, `baseline` found feasible solutions on **15 of those 50 instances** (1 optimal), suggesting that giving `miplib-relax` a slightly higher LP time limit (e.g., 15–30s, amortized once across all children!) could unlock relax-and-fix on another chunk of MIPLIB.
- **Cross-version repeatability (`miplib-relax-and-fix` v2 vs v3):** Across 720 matched `(instance, seed)` pairs, **717 / 720 (99.6%)** matched feasibility (the 3 flips are `uccase9` × 3 seeds where the parent LP crossed 8s), **713 / 720 (99.0%)** matched solve status, and **354 / 364** feasible pairs had identical objectives (the 10 diffs were normal 8s cutoff jitter on `time_limit` instances).

---

## 5. Feature Spotlight: Relative Metrics & Primal Gap (`745ec54`, `9009f5f`)

### Verification & Critical Finding

- **Incremental live maintenance works with zero drift:** Running `bun run opt metrics refresh` immediately after all 1,200 new jobs finished returned `refreshed relative metrics on 242 instances: 0 jobs changed`, confirming both live per-job updates and the change-only write optimization from `9009f5f`.
- **Critical edge case — pre-migration `objective_sense = NULL` blocks `best_known_objective`:**
  - All 240 `miplib` baseline rows, all 4 `toy-example` rows, and all 720 orphaned `miplib-relax-and-fix` v2 rows ran before commit `745ec54` added `objective_sense`, so their `objective_sense` is `NULL`.
  - In [`src/metrics/primal-gap.ts:60-65`](../../src/metrics/primal-gap.ts#L60-L65), `bestKnownObjective` deduplicates `objectiveSense` across all feasible candidates on an instance and returns `null` if `senses.length !== 1 || sense === null`.
  - Because `miplib` baseline (or an orphaned v2 job) had a feasible solution on **170 of the 173** feasible MIPLIB instances, `senses` evaluates to `[null, "minimize"]` or `[null]`, leaving `best_known_objective = NULL` and `primal_gap = NULL` on **170 / 173** feasible instances!
  - Only **3 instances** (`co-100`, `momentum1`, `neos-4722843-widden` — where *only* `lp-rank` was feasible) have `primal_gap` populated in SQLite right now, which skews the UI's "Primal gap by sweep" chart to `n = 3` (`lp-rank: 0.000`, `baseline: 1.000`, `random: 1.000`).

### Recommended Follow-ups

1. **Fix `primal_gap` coverage for pre-migration rows:** Either ignore `null` senses in `bestKnownObjective` when all non-null senses on an instance agree (plus backfill or rerun `miplib` baseline with a bumped `version` so baseline rows get `objective_sense`), and run `bun run opt sweep prune --yes` to remove the 960 orphaned v2 jobs so UI sweep averages reflect only active sweeps.
2. **Test a lower `fixingRatio` for `lp-rank` (e.g., `0.6`–`0.7`):** Since `lp-rank` fixes the highest-reduced-cost columns first, `0.8` over-constrains 65/190 instances (vs 56 for random) while being 2× faster in median runtime — slightly relaxing `fixingRatio` on `lp-rank` may recover feasibility on many of those 13 `lp-rank`-only infeasibles while keeping its sharp objective quality.
3. **Raise `miplib-relax` `timeLimitSec` (e.g., `20–30s`):** Because `dependsOn` amortizes the LP solve once across all child heuristics, investing more LP budget unlocks the 50 currently failed instances across every downstream sweep.
