# MIPLIB 2017 Sweeps Report — 2026-12-04

Focus: **Full `v3` benchmark across all 8 declared sweeps** in [`opt.sweeps.ts`](../../opt.sweeps.ts) on **HiGHS `1.16.1`** (`ae2dc9ee9`) with the new `ObjectiveMismatchError` solution guard — evaluating two-phase named data sources (`lp` and `incumbent`, `8357b41`), **`first-feasible`** (`8357b41`), **RINS** (`e919fc6`), **Random LNS** (`fe56bfc`), and the relative-metrics fix (`6bd794a`), alongside `baseline`, `relax-and-fix` (`random`, `seed=0`), and `relax-and-fix` (`lp-rank`).

All 1,684 jobs ran fresh on 4 parallel worker processes (`threads=1`, `timeLimitSec=8`, `jobTimeLimitSec=60`, `version="v3"`).

---

## Executive Summary

1. **Clean Full-Suite Completion on HiGHS `1.16.1` (1,684 jobs, 0 unexpected errors, 0 guard trips):**
   - All 8 sweeps completed from scratch in **30m 31s** wall time (`1,831.3s`, `16:19:43Z → 16:50:14Z`) with **0** orphaned jobs and **0** unexpected failures.
   - Every failure (`51` in `relax-and-fix`, `51` in `lp-rank`, `98` in `rins`, `83` in `random-lns`) was an expected fast-fail `SourceJobNoSolutionError` when a Phase 1 source (`lp` and/or `incumbent`) timed out.
   - **Solution-objective guard verified 100% clean:** `0` `ObjectiveMismatchError` triggers across all 1,684 jobs and `0` LP-bound or MIPLIB-optimum violations across all **850** primal solutions (eliminating all 4 warm-start mismatches seen earlier on HiGHS `1.16.0`; see Section 6).
   - **Live relative metrics (`6bd794a`) verified clean:** `172/172` feasible MIPLIB instances have `best_known_objective` and `primal_gap` populated in SQLite with `0` null `objective_sense` rows and `0` drift on `opt metrics refresh` (`242 instances: 0 jobs changed`).

2. **RINS is the Strongest Heuristic When Both Sources Succeed (`lp ∩ incumbent`, 142 instances):**
   - **100% feasible (142/142)** with **0** infeasibles and **0** regressions vs. the starting incumbent, **97/142 (68.3%)** restricted subproblems proven optimal, and **0.89s median solve time** (**9.0× faster** than baseline's `8.01s`; even including both Phase 1 sources, `0.83s LP + 1.83s first-feasible + 3.26s RINS = 5.92s` mean vs. `7.80s` baseline).
   - Achieves the **lowest mean active primal gap (`0.1345`)** and **lowest median primal gap (`0.0092`)** of all heuristics — well ahead of `random-lns` (`0.1924` / `0.0533`), `relax-and-fix` (`0.3354` / `0.0660`), and `lp-rank` (`0.3520` / `0.0643`), and closest to full 8s `baseline` (`0.1020`).
   - Improves over the `first-feasible` start on **108/142 (76.1%)** instances (cutting mean active primal gap by **62%**, from `0.3506 → 0.1345`), hits **22 exact MIPLIB optima** and **59 within 5%** (most of any heuristic), and wins head-to-head against **`random-lns` (72–39–31)**, **`relax-and-fix` (75–44–23)**, and **`lp-rank` (77–41–24)**.

3. **Random LNS is the Fastest Primal Improver and Dominates Hard-LP Instances:**
   - **100% feasible (157/157)**, **115/157 (73.2%)** restricted subproblems proven optimal, **0.54s median runtime** (**15× faster** than baseline; `4.56s` mean end-to-end including `first-feasible`), improving over `first-feasible` on **122/157 (77.7%)** instances and hitting **17 exact MIPLIB optima**.
   - Because `random-lns` depends only on `incumbent` (not `lp`), it runs on **15 hard-LP instances** where `miplib-relax` timed out (so `rins`, `relax-and-fix`, and `lp-rank` all failed). On those 15 instances, **`random-lns` goes 7–1–7 against 8s `baseline`** — e.g. `opm2-z10-s4` (`0 → -1,646` in `0.14s*`), `map16715-04` (`-25 → -57` in `0.56s*`), `netdiversion` (`1,182 → 626` in `0.48s*`), `savsched1` (`44,016.1 → 26,029.7`), and `highschool1-aigio` (`14,928 → 8,857` in `0.79s*`).

4. **Strong Complementarity Across All 4 Heuristic Families (240 instances):**
   - **Feasibility expansion comes from LP-only heuristics (`relax-and-fix` + `lp-rank`):** On the 47 instances where `lp` succeeded but `first-feasible`/`baseline` timed out, `relax-and-fix` (`random` + `lp-rank`) recovers **+15 feasible instances**, lifting benchmark coverage from **157 → 172 / 240 (65.4% → 71.7%)**.
   - **Quality expansion comes from LNS (`rins` + `random-lns`) + `relax-and-fix`:** Adding all 4 heuristics to `baseline` cuts mean MIPLIB-reference primal gap from **0.4840 → 0.3916**, raises exact MIPLIB optima from **35 → 45 (+10)**, within `1%` from **55 → 67 (+12)**, and within `5%` from **67 → 92 (+25)**. Every heuristic is **strictly best** across the full suite on 15–23 instances (`baseline`: 48, `rins`: 23, `lp-rank`: 19, `relax-and-fix`: 17, `random-lns`: 15).

---

## 1. Execution Summary & Wall-Clock Performance

| Sweep | Phase / Role | Total | Done | Failed | Feasible | Optimal | Sol. Limit | Infeasible | `time_limit` (sol / no-sol) | Median / Mean RT | Wall Time (4 cores) |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| `toy-example` | sanity | 4 | 4 | 0 | 4 (100%) | 4 | 0 | 0 | 0 / 0 | 0.00s / 0.00s | 0.2s |
| `miplib-relax` | Phase 1: `lp` | 240 | 240 | 0 | **189** (78.8%) | 189 | 0 | 0 | 0 / 51 | 0.31s / 2.53s | **3m 15s** (194.9s) |
| `miplib-first-feasible` | Phase 1: `incumbent` | 240 | 240 | 0 | **157** (65.4%) | 3 | 154 | 1 | 0 / 82 | 4.03s / 4.87s | **5m 35s** (335.4s) |
| `miplib` | baseline | 240 | 240 | 0 | **157** (65.4%) | 19 | 0 | 1 | 138 / 82 | 8.02s / 8.52s | **9m 15s** (555.1s) |
| `miplib-relax-and-fix` | R&F `random` (`seed=0`) | 240 | 189 | 51 | **121** (50.4%) | 53 | 0 | 56 | 68 / 12 | 3.29s / 4.16s | **4m 01s** (241.0s) |
| `miplib-relax-and-fix-lp-rank` | R&F `lp-rank` | 240 | 189 | 51 | **116** (48.3%) | 52 | 0 | 64 | 64 / 9 | 1.73s / 3.79s | **3m 47s** (226.9s) |
| `miplib-rins` | RINS (`lp` + `incumbent`) | 240 | 142 | 98 | **142** (59.2%) | **97** | 0 | **0** | 45 / 0 | **0.89s** / 3.26s | **2m 39s** (159.3s) |
| `miplib-random-lns` | Random LNS (`incumbent`) | 240 | 157 | 83 | **157** (65.4%) | **115** | 0 | **0** | 42 / 0 | **0.54s** / 2.71s | **2m 33s** (153.1s) |

- **Total wall time for all 8 sweeps (1,684 jobs):** `30m 31s` (`1,831.3s`), total solve CPU `6,212.0s` (~3.39× effective parallelism across 4 workers after model load, presolve, Parquet save, and fast-fail overhead).
- **`toy-example` sanity check:** `toy-mip` (`-6` MIP / `-7` LP) and `toy-lp` (`-11` MIP / `-11` LP) all solved to `optimal` in `<0.5 ms`, with `primal_gap = 0` on primal runs and `NULL` on relaxations.
- **Failure breakdown (100% expected `SourceJobNoSolutionError`, 0 `ObjectiveMismatchError`):**
  - `miplib-relax-and-fix` & `miplib-relax-and-fix-lp-rank`: `51` missing `lp` each.
  - `miplib-rins`: `98` (`51` missing `lp` + `47` missing `incumbent`).
  - `miplib-random-lns`: `83` missing `incumbent` (`82` `time_limit` + `1` `infeasible`).

---

## 2. Phase 1 Data Sources (`lp` & `incumbent`) and Reuse Efficiency

### 2.1 Source Coverage Partition Across 240 MIPLIB Instances

| Partition | Instances | Share | Active Heuristics | Key Outcome |
|---|---:|---:|---|---|
| **`lp ∩ incumbent` (Both solved)** | **142** | 59.2% | All 4 heuristics + baseline | Apples-to-apples benchmark cohort; RINS leads all heuristics |
| **`lp` only** (`incumbent` timed out / infeas.) | **47** | 19.6% | `relax-and-fix`, `lp-rank` | R&F recovers **+15 feasible instances** (`baseline` gets 0) |
| **`incumbent` only** (`lp` timed out) | **15** | 6.3% | `random-lns` | `random-lns` beats `baseline` **7–1–7** |
| **Neither solved** | **36** | 15.0% | None (baseline also 0/36) | Hardest 36 instances; 0 feasible across all sweeps |

### 2.2 `miplib-first-feasible` Performance (`maxImprovingSols = 1`)

- Matches `miplib` baseline's feasible set **100% identically (`157/157` exact overlap, 0 differences)**: `154` stopped by `solution_limit`, `3` proven `optimal`, `1` `infeasible`, `82` `time_limit`.
- **Fast on feasible instances, bottlenecked by no-solution timeouts:** The `157` feasible instances took just **379.1 CPU-s** (**0.94s median**, `2.41s` mean), whereas the `83` non-feasible instances consumed **789.7 CPU-s** (`67.6%` of total sweep compute, `9.51s` mean) running to the 8s limit.
- Overall wall time was **335.4s vs. 555.1s** for `miplib` baseline (**40% faster**), writing `157` Parquet incumbent files (`14.7 ms` mean / `10.8 ms` median save time).

### 2.3 Named Data Source Reuse Savings

| Source Sweep | Solved | Solve CPU (1×) | Phase 2 Readers | Gross Avoided CPU | Net Saved CPU | Child Presolve Hook (mean / med / max) |
|---|---:|---:|---:|---:|---:|---:|
| `miplib-relax` (`lp`) | 189 | 607.6 s | 3 (`R&F`, `lp-rank`, `RINS`) | 1,822.8 s | **1,215.2 s** | `3.5–9.1 ms` / `2.0–3.4 ms` / `96.9 ms` |
| `miplib-first-feasible` (`incumbent`) | 157 | 1,168.8 s | 2 (`RINS`, `random-LNS`) | 2,337.6 s | **1,168.8 s** | `3.5–7.6 ms` / `2.0–4.1 ms` / `63.6 ms` |
| **Combined Phase 1 Reuse** | — | **1,776.4 s** | **5 reader sweeps** | **4,160.4 s** | **2,384.0 s** (~9.9 min wall on 4 cores) | **< 10 ms mean across all heuristics** |

---

## 3. Heuristic Comparison: RINS & Random LNS vs. Relax-and-Fix & Baseline

### 3.1 Clean Apples-to-Apples Cohort: 142 Common-Source Instances (`lp ∩ incumbent`)

Every one of the 6 primal sweeps ran to completion (`0` failed jobs) on these 142 instances, and all 142 have MIPLIB reference values.

| Metric (142 common-source instances) | `miplib` baseline | `miplib-rins` | `miplib-random-lns` | `relax-and-fix` (rand) | `relax-and-fix` (`lp-rank`) | `first-feasible` |
|---|---:|---:|---:|---:|---:|---:|
| Feasible solutions | **142** (100%) | **142** (100%) | **142** (100%) | 109 (76.8%) | 107 (75.4%) | **142** (100%) |
| Proven optimal (restricted MIP for heuristics) | 18 | **97** | **104** | 45 | 48 | 2 |
| Proven infeasible (restricted MIP) | 0 | **0** | **0** | 30 (21.1%) | 33 (23.2%) | 0 |
| `time_limit` without solution | 0 | **0** | **0** | 3 | 2 | 0 |
| Active primal gap — mean | **0.1020** | **0.1345** | 0.1924 | 0.3354 | 0.3520 | 0.3506 |
| Active primal gap — median | **0.0000** | **0.0092** | 0.0533 | 0.0660 | 0.0643 | 0.2429 |
| Active primal gap — feasible only (mean / med) | **0.1020 / 0.0000** | **0.1345 / 0.0092** | 0.1924 / 0.0533 | 0.1341 / 0.0224 | 0.1401 / 0.0106 | 0.3506 / 0.2429 |
| MIPLIB-ref primal gap — mean | **0.2094** | **0.2406** | 0.2862 | 0.3915 | 0.4066 | 0.4131 |
| Exact MIPLIB opt (`≤ 0.01%`) | **33** | **22** | 15 | 13 | 16 | 8 |
| Within `1%` / `5%` of MIPLIB opt | **53 / 65** | **37 / 59** | 26 / 40 | 30 / 49 | 32 / 50 | 11 / 21 |
| Sets / ties active BKO | **79** | **58** | 33 | 29 | 36 | 13 |
| Solve runtime — mean / median | 7.80s / 8.01s | **3.26s / 0.89s** | **2.72s / 0.53s** | 4.48s / 5.15s | 4.10s / 2.92s | 1.83s / 0.69s |
| End-to-end mean time (incl. Phase 1 source) | 7.80s | **5.92s** (`+lp+ff`) | **4.56s** (`+ff`) | 5.31s (`+lp`) | 4.93s (`+lp`) | 1.83s |
| Presolve hook time — mean / median | — | **3.5 / 2.0 ms** | 6.1 / 4.1 ms | 4.6 / 3.4 ms | 7.0 / 3.2 ms | — |

### 3.2 Full Benchmark View: All 240 MIPLIB Instances

| Metric (all 240 MIPLIB instances) | `miplib` baseline | `miplib-rins` | `miplib-random-lns` | `relax-and-fix` (rand) | `relax-and-fix` (`lp-rank`) | `first-feasible` |
|---|---:|---:|---:|---:|---:|---:|
| Done / Failed (missing source) | 240 / 0 | 142 / 98 | 157 / 83 | 189 / 51 | 189 / 51 | 240 / 0 |
| Feasible / 240 | **157** (65.4%) | 142 (59.2%) | **157** (65.4%) | 121 (50.4%) | 116 (48.3%) | **157** (65.4%) |
| Active primal gap — mean (172 w/ BKO) | **0.1884** | 0.2855 | **0.2473** | 0.3816 | 0.4142 | 0.3971 |
| Active primal gap — feasible only (mean / med) | **0.1109 / 0.0000** | 0.1345 / **0.0092** | 0.1753 / 0.0440 | **0.1209** / 0.0129 | 0.1314 / **0.0090** | 0.3395 / 0.2387 |
| MIPLIB-ref primal gap — mean (232 w/ ref) | **0.4840** | 0.5352 | **0.5290** | 0.5875 | 0.6051 | 0.6107 |
| Exact MIPLIB opt (`≤ 0.01%`) | **35** | **22** | 17 | 13 | 16 | 10 |
| Within `1%` / `5%` of MIPLIB opt | **55 / 67** | **37 / 59** | 28 / 43 | 31 / 55 | 33 / 55 | 13 / 23 |
| Sets / ties active BKO | **87** | **58** | 47 | 38 | 42 | 20 |
| **Strictly best across all 6 sweeps** | **48** | **23** | **15** | **17** | **19** | **0** |

### 3.3 Head-to-Head Matchups (142 Common-Source Instances)

| Matchup (A vs B) | A Wins (sole feas. + better obj.) | B Wins (sole feas. + better obj.) | Ties (equal obj.) | Both No Sol. |
|---|---:|---:|---:|---:|
| `rins` vs `random-lns` | **72** (0 + 72) | 39 (0 + 39) | 31 | 0 |
| `rins` vs `relax-and-fix` | **75** (33 + 42) | 44 (0 + 44) | 23 | 0 |
| `rins` vs `lp-rank` | **77** (35 + 42) | 41 (0 + 41) | 24 | 0 |
| `rins` vs `baseline` | 44 (0 + 44) | **67** (0 + 67) | 31 | 0 |
| `rins` vs `first-feasible` | **108** (0 + 108) | **0** (0 + 0) | 34 | 0 |
| `random-lns` vs `relax-and-fix` | 63 (33 + 30) | **65** (0 + 65) | 14 | 0 |
| `random-lns` vs `lp-rank` | **70** (35 + 35) | 61 (0 + 61) | 11 | 0 |
| `random-lns` vs `baseline` | 38 (0 + 38) | **78** (0 + 78) | 26 | 0 |
| `random-lns` vs `first-feasible` | **114** (0 + 114) | **0** (0 + 0) | 28 | 0 |
| `lp-rank` vs `relax-and-fix` | **48** (4 + 44) | 40 (6 + 34) | 25 | 29 |
| `random-lns` vs `baseline` *(all 240)* | 45 (0 + 45) | **79** (0 + 79) | 33 | 83 |

*On the **15 incumbent-only** instances (`lp` timed out), `random-lns` wins **7–1–7** vs. `baseline`, turning its 142-instance `38–78` deficit into `45–79` across all 240.*

---

## 4. Mechanism Deep-Dive: Why RINS Outperforms Random LNS (and Where Random LNS Wins)

### 4.1 Column Fixing Behavior

| Heuristic | Fixing Rule | Done | `num_zero` (med / mean) | `num_fixed` (med / mean) | `fixed / zero` Ratio (mean / med / p10–p90) | `fixed == 0` | `fixed == zero` |
|---|---|---:|---:|---:|---:|---:|---:|
| **`miplib-rins`** | `lp == 0 && inc == 0` (data-driven) | 142 | 1,367 / 10,330 | 1,340 / 10,201 | **92.2% / 98.9%** (77.6%–100.0%) | 5 (4 w/ `zero=0`) | **29** |
| **`miplib-random-lns`** | 80% seeded sample of `inc == 0` | 157 | 2,127 / 15,350 | 1,702 / 12,280 | **80.2% / 80.0%** (80.0%–80.1%) | 0 | 1 |
| **`miplib-relax-and-fix`** | 80% seeded sample of `lp == 0` | 189 | 2,542 / 14,682 | 2,034 / 11,745 | **80.0% / 80.0%** (79.8%–80.1%) | 5 (5 w/ `zero=0`) | 0 |
| **`miplib-relax-and-fix-lp-rank`** | Top 80% of `lp == 0` by `\|rc\|` | 189 | 2,542 / 14,682 | 2,034 / 11,745 | **80.0% / 80.0%** (79.8%–80.1%) | 5 (5 w/ `zero=0`) | 0 |

### 4.2 RINS Adaptive Fixing Ratio Breakdown (142 Instances)

| RINS `num_fixed / num_zero` Bucket | Instances | Optimal | Improved over `first-feasible` | Mean Runtime | Mean Active Primal Gap |
|---|---:|---:|---:|---:|---:|
| `0%` (no columns fixed) | 5 | 0 | 3 (60%) | 8.20s | 0.0324 |
| `(0%, 80%)` (high LP–incumbent disagreement) | 17 | 6 | **16 (94%)** | 6.06s | **0.0067** |
| `[80%, 95%)` | 16 | 13 | **16 (100%)** | **2.19s** | 0.1245 |
| `[95%, 100%)` | 75 | 61 | 52 (69%) | 2.26s | 0.1380 |
| `100%` (every LP zero fixed) | 29 | 17 | 21 (72%) | 3.92s | 0.2235 |

Key insight:
- **RINS automatically adapts neighborhood size to LP–incumbent disagreement.** When the incumbent disagrees widely with the LP (`(0%, 80%)` fixing, `n=17`), RINS leaves a larger targeted sub-MIP free and achieves a **0.0067 mean primal gap** (improving 16/17). When they agree tightly (`[95%, 100%)`, `n=75`), RINS collapses the model (`2.26s` mean, `81%` proven optimal).
- **Random LNS trades quality for speed and LP independence:** Fixing a blind 80% of incumbent zeros solves in `0.54s` median (`73.2%` optimal) and reaches the 15 hard-LP instances where RINS cannot run.
- **Warm-start guarantees 0% infeasibility:** Unlike `relax-and-fix` (`29.6%`–`33.9%` infeasible restricted MIPs), both `rins` and `random-lns` fix only columns where the incumbent is already zero, so the starting incumbent is mathematically guaranteed feasible (`0/299` infeasibles, `0/299` no-solution timeouts).

### 4.3 Standout Wins by New Heuristics

**Top `miplib-rins` Strictly-Best Wins (23 instances total):**

| Instance | `rins` Obj (Time) | Runner-up Sweep & Obj | Gain vs. Runner-up | MIPLIB Ref Opt | `rins` Ref Gap |
|---|---:|---|---:|---:|---:|
| **`supportcase7`** | **`-952.15`** (8.27s) | `random-lns`: `952.69` | **100.0%** | `-1,132.22` | 15.90% |
| **`neos-662469`** | **`384,782`** (8.00s) | `baseline`: `1,489,178` | **74.2%** | `184,380` | 52.08% |
| **`neos-5188808-nattai`** | **`0.4295`** (8.01s) | `lp-rank`: `1.0369` | **58.6%** | `0.1103` | 74.32% |
| **`neos-3402294-bobin`** | **`0.06725`** (1.53s*) | `relax-and-fix`: `0.1275` | **47.3%** | `0.06725` | **0.00%** (exact!) |
| **`supportcase40`** | **`25,047.83`** (8.01s) | `random-lns`: `30,101.82` | **16.8%** | `24,256.31` | **3.16%** |
| **`neos-5195221-niemur`** | **`0.00959`** (0.13s*) | `random-lns`: `0.01136` | **15.5%** | `0.00384` | 60.02% |
| **`lotsize`** | **`1,502,783`** (8.00s) | `random-lns`: `1,767,221` | **15.0%** | `1,480,195` | **1.50%** |
| **`CMS750_4`** | **`290`** (8.04s) | `relax-and-fix`: `311` | **6.8%** | `252` | 13.10% |
| **`timtab1`** | **`780,546`** (8.00s) | `random-lns`: `822,235` | **5.1%** | `764,772` | **2.02%** |

**Top `miplib-random-lns` Strictly-Best Wins (15 instances total):**

| Instance | `random-lns` Obj (Time) | Runner-up Sweep & Obj | Gain vs. Runner-up | MIPLIB Ref Opt | `lns` Ref Gap | Note |
|---|---:|---|---:|---:|---:|---|
| **`opm2-z10-s4`** | **`-1,646`** (0.14s*) | `baseline`: `0` | **100.0%** | `-33,269` | 95.05% | `incumbent`-only (LP TL) |
| **`reblock115`** | **`-403,321.52`** (0.01s*) | `lp-rank`: `-13,382.02` | **96.7%** | `-36,800,603` | 98.90% | 30× better than next best |
| **`map16715-04`** | **`-57`** (0.56s*) | `baseline`: `-25` | **56.1%** | `-111` | 48.65% | `incumbent`-only (LP TL) |
| **`netdiversion`** | **`626`** (0.48s*) | `baseline`: `1,182` | **47.0%** | `242` | 61.34% | `incumbent`-only (LP TL) |
| **`savsched1`** | **`26,029.70`** (8.05s) | `baseline`: `44,016.10` | **40.9%** | `3,217.7` | 87.64% | `incumbent`-only (LP TL) |
| **`highschool1-aigio`** | **`8,857`** (0.79s*) | `baseline`: `14,928` | **40.7%** | `0` | 100.00% | `incumbent`-only (LP TL) |
| **`rmatr200-p5`** | **`5,730`** (2.91s*) | `baseline`: `6,633` | **13.6%** | `4,521` | 21.10% | Both sources available |
| **`supportcase12`** | **`-7,431.29`** (8.07s) | `baseline`: `-7,026.65` | **5.4%** | `-7,559.53` | **1.70%** | `incumbent`-only (LP TL) |
| **`b1c1s1`** | **`27,290.61`** (8.03s) | `rins`: `28,174.70` | **3.1%** | `24,544.25` | 10.06% | Both sources available |

*(Asterisk `*` denotes restricted MIP proven optimal.)*

---

## 5. Portfolio Impact Across All 240 MIPLIB Instances

| Portfolio | Feasible / 240 | Mean Active Gap (172 w/ BKO) | Mean MIPLIB-Ref Gap (232 w/ ref) | Exact MIPLIB Opt (`≤ 0.01%`) | Within `1%` | Within `5%` |
|---|---:|---:|---:|---:|---:|---:|
| `first-feasible` only | 157 (65.4%) | 0.3971 | 0.6107 | 10 | 13 | 23 |
| `miplib` baseline only | 157 (65.4%) | 0.1884 | 0.4840 | 35 | 55 | 67 |
| `baseline` + LNS (`rins` + `random-lns`) | 157 (65.4%) | 0.1082 | 0.4528 | 40 (+5) | 62 (+7) | 80 (+13) |
| `baseline` + R&F (`random` + `lp-rank`) | **172** (71.7%) | 0.0534 | 0.4078 | 43 (+8) | 65 (+10) | 84 (+17) |
| Heuristics only (`R&F` + `lp-rank` + `RINS` + `random-LNS`) | **172** (71.7%) | **0.0480** | 0.4161 | 33 | 54 | 81 |
| **All 6 Primal Sweeps Combined** | **172 (71.7%)** | **0.0000** | **0.3916** | **45 (+10)** | **67 (+12)** | **92 (+25)** |

The **heuristics-only portfolio** (without running 8s `baseline`) outperforms `baseline` on feasible coverage (`172` vs. `157`), mean active primal gap (`0.0480` vs. `0.1884`), mean MIPLIB-ref gap (`0.4161` vs. `0.4840`), and within-5% count (`81` vs. `67`). Adding `baseline` contributes another `+12` exact optima and `+11` within-5% solutions.

---

## 6. Upstream Fix & Solution-Objective Guard Verification

An earlier run on **HiGHS `1.16.0`** uncovered an upstream regression (introduced in `v1.16.0` via PR #3523 and fixed in `v1.16.1`) where `setStartSolution` + presolve caused HiGHS to report a reduced-space objective while leaving `col_value` on the un-postsolved start vector (`4/294` warm-started jobs: `neos-3083819-nubu`, `physiciansched6-2`, `netdiversion`, `rail507`, including an invalid `5,709,258 < LP` objective on `neos-3083819-nubu`).

After bumping `GIT_TAG` to **`v1.16.1`** in [`native/CMakeLists.txt`](../../native/CMakeLists.txt) and adding an `ObjectiveMismatchError` guard in [`src/ffi/highs.ts`](../../src/ffi/highs.ts) (backed by `opt_highs_solution_objective` in [`native/opt_solution.cpp`](../../native/opt_solution.cpp)):

- **0 / 1,684** jobs tripped `ObjectiveMismatchError` across the entire rerun.
- **0 / 850** primal solutions fell below either `miplib-relax`'s LP bound or the MIPLIB reference optimum.
- All 4 previously affected instances solved cleanly with matching `col_value` vectors (`neos-3083819-nubu`: `6,330,937`, `physiciansched6-2`: `50,025`, `netdiversion`: `626`, `rail507`: `187`).

### Recommended Follow-Ups

1. **Raise `miplib-relax` LP time limit (e.g., `20–30s`):** Amortized across 3 downstream sweeps (`relax-and-fix`, `lp-rank`, `rins`), solving more of the 51 LP-timeout instances unlocks all LP-dependent heuristics — especially `rins` on the 15 `incumbent`-only instances.
2. **Evaluate a slightly looser `fixingRatio` on `random-lns` (`0.6–0.7`) and `lp-rank` (`0.6–0.7`):** `random-lns` finishes in a median of just `0.54s` (`73.2%` hitting optimal in its 80%-fixed neighborhood), leaving ~`7.5s` of its `8s` budget unused; freeing more columns should convert that unused budget into better primal quality.
