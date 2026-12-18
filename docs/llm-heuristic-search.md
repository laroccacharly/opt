# LLM Heuristic Search — Design

Goal: let an LLM write, run, and refine its own presolve hook (a `Heuristic`, see
[`src/heuristics/heuristic.ts`](../src/heuristics/heuristic.ts)) against a training set, then
measure the chosen LLM heuristic once on a test set it never saw.

Learning a policy (GNN branching, learned LNS) is not the plan: 240 heterogeneous MIPLIB
instances are too few for a model with many parameters. An LLM heuristic is a short program with few
effective parameters, so a search over programs (FunSearch / EoH style) suits small data better.
Generalization is not expected to be strong; the protocol below is built so that whatever we
measure is honest.

## 1. Data

- **Search pool**: MIPLIB 2017 *collection* (~1,065 instances, objectives already in
  `miplib2017.solu`), minus the 240 benchmark instances. Until the collection is wired in, the
  pool is the 240 benchmark instances themselves.
- **Test set**: the 240 benchmark instances when the collection is used; otherwise the test
  split below.
- **Usable instances only**: drop instances that give no signal:
  - trivial: plain HiGHS proves optimality in about 1 s;
  - out of reach: no source the LLM heuristic needs (`incumbent`, `lp`) solved within its time limit.
  On the benchmark this leaves about 150 of 240.

## 2. Splits

| Split | Share | Seen by | Used for |
|---|---:|---|---|
| Train | ~60% | the LLM, as feedback | scoring LLM heuristics and telling the LLM what worked |
| Validation | ~20% | the harness only | stopping the search and choosing the final LLM heuristic |
| Test | ~20% | nobody until the end | one final measurement |

One fixed split, not k-fold: k-fold means running the whole search k times, which is too costly
for an LLM search, and it measures the search procedure rather than choosing an LLM heuristic. Several
seeds per instance reduce noise instead.

How the split is built:

1. **Difficulty bucket** per instance, from the plain HiGHS sweep: easy (solved fast),
   medium (feasible, primal gap < 5%), hard (gap ≥ 5% or no solution).
2. **Groups**: instances from the same model or generator (e.g. `neos-*` variants of one
   problem, `mapXXXX-*`) form one group. Most instances are a group of one.
3. **Assign whole groups** to train / validation / test so that each split has about the same
   easy / medium / hard mix (greedy assignment). Near-duplicates never straddle two splits.
4. The split is saved as data (instance → split) and never changes during a search.

## 3. Search loop

1. The LLM proposes an LLM heuristic (or a mutation of an earlier one).
2. **Screen**: run it on a small fixed subset of train (~40 instances). Discard it if it is clearly
   worse than the current best.
3. **Score**: run survivors on all of train, several seeds each.
4. **Feedback** to the LLM: aggregate score plus results broken down by instance features
   (size, density, integer mix, difficulty bucket), never per-instance results by name, so it
   writes rules that can carry over instead of memorizing instances.
5. **Validation check**, every N generations: the harness runs the top 3–5 LLM heuristics on validation
   and logs the score. The LLM never sees it.
6. **Stop** when the best validation score stops improving, even if train keeps rising. A
   growing train–validation gap means the search is overfitting.
7. **Pick** the LLM heuristic with the best validation score, not the best train score.
8. **Test** it once. Report overall and per difficulty bucket.

The validation set stays useful only as long as its numbers never reach the LLM's prompts.

## 4. Fitness

Raw gaps are not averaged: a few hard instances would dominate. Per instance, compare against a
reference heuristic (`random-lns` to start, then the current best):

- win / tie / loss on primal gap, with a tie tolerance;
- or clipped relative gap improvement, averaged;
- mean over seeds before comparing; count only clear wins.

The time `decide` takes counts toward the instance's time budget, so a slow LLM heuristic cannot win by spending
time outside the clock.

Simpler code is preferred: the score includes a small penalty on code length, which also
discourages instance-specific `if` branches.

## 5. Statistical power

With ~150 usable instances and a 60/20/20 split (about 90 / 30 / 30), beating the reference
on 30 test instances at the 5% level takes roughly a **20–10** win/loss record (sign test).
Smaller gains look the same as noise. This is the main reason to add the collection.

## 6. Cost

The `random-lns` sweep took about 2.5 min for 157 instances on 4 workers, so roughly
20–25 full train evaluations per hour. Screening on ~40 instances lets most LLM heuristics be
rejected in under a minute.

## 7. Safety

An LLM heuristic is code written by an LLM, and the search keeps whatever scores best, so a
variant that cheats would win. It must not:

- touch the network, the file system, the SQLite database or other jobs' files;
- read anything that leaks the answer: `miplib2017.solu`, `best_known_objective`, other
  splits' results;
- change how it is measured: HiGHS time limit, thread count, the reported objective;
- run without limits on time or memory.

Three layers cover this, without an OS sandbox:

1. **The contract (7.1)**: the LLM heuristic returns a decision as data; it cannot touch the
   solver.
2. **The allowlist (7.2)**: the code may only use names it declares itself or names on our list,
   so it has nothing to reach the outside with.
3. **The harness**: checks the decision, kills the worker after `jobTimeLimitSec`, counts the
   time `decide` takes toward the budget, and checks the reported objective against
   `c·x + offset` (`ObjectiveMismatchError`).

### 7.1 The contract: the LLM heuristic returns data, not side effects

The LLM heuristic never gets the HiGHS handle. It gets plain arrays and returns
a decision; the trusted harness applies it with its own steps
([`src/solve/steps.ts`](../src/solve/steps.ts)):

```ts
// Input: everything the LLM heuristic may read, already copied into plain arrays.
interface LlmHeuristicInput {
  readonly columns: {
    readonly integrality: Int32Array
    readonly lower: Float64Array
    readonly upper: Float64Array
    readonly cost: Float64Array
    readonly degree: Int32Array
  }
  readonly matrix: { readonly start: Int32Array; readonly index: Int32Array; readonly value: Float64Array }
  readonly rows: { readonly lower: Float64Array; readonly upper: Float64Array }
  readonly incumbent?: Float64Array
  readonly lp?: { readonly colValues: Float64Array; readonly reducedCosts: Float64Array }
  readonly seed: number
}

// Output: what the harness will do before the main solve.
interface LlmHeuristicDecision {
  readonly fix: ReadonlyArray<{ readonly column: number; readonly value: number }>
  readonly start: "incumbent" | "none"
}

// What an LLM heuristic file exports by default.
interface LlmHeuristic {
  // The sources it reads; the worker only fills in those.
  readonly needs: ReadonlyArray<"incumbent" | "lp">
  // `lib` is the helper library (section 7.2), passed in rather than imported.
  readonly decide: (input: LlmHeuristicInput, lib: LlmHeuristicLib) => LlmHeuristicDecision
}
```

This removes most of the attack surface in one step: a decision cannot change the time limit,
read files or skip the objective guard, and the harness checks it (indices in range, values
within bounds and integral on integer columns). Widening what an LLM heuristic may do means adding a field
to `LlmHeuristicDecision`, reviewed by a person. The existing heuristics (`random-lns`, `rins`,
`relax-and-fix`) can be rewritten in this form, which checks the contract is expressive enough.

New plumbing: a native step to fix a column to any value (today only `fixColumnsToZero`
exists), and building `LlmHeuristicInput` from the loaded model and the sources.

### 7.2 Allowlist

A blocklist (no `fetch`, no `eval`, …) always has holes: `globalThis["fe" + "tch"]`,
`(0, eval)`, a cast through `unknown`, or `[].constructor.constructor("return process")()`,
which reaches `Function` from any object. An allowlist rejects all of these by default, because
none of those names are on it.

**Rule: every name and every property the code uses is either declared by the LLM heuristic
itself or on our list.** Agoric's Jessie, a safe subset of JavaScript for running untrusted code
without an OS sandbox, is a precedent for this.

#### Enforcement

1. **The type checker is the allowlist.** The file is checked with `noLib: true` and one
   declarations file we write, `shared/llm-heuristic.ts`. It holds the contract types, the
   helper library, and bare `Array`, `Number`, `String`, `Boolean`, `Object`, `Function`,
   `RegExp` and `IArguments` types (required by `noLib`) with only the members we allow.
   `fetch`, `Bun`, `process`, `globalThis`, `eval`, `Function` and `require` do not exist,
   and since no type declares `constructor` or `__proto__`, `x.constructor` does not
   type-check either.
2. **A syntax check closes what types cannot.** The file is parsed (e.g. with `oxc-parser`) and
   rejected if it contains:
   - ways to lie to the type checker: `as`, `<T>` casts, the `!` non-null assertion, `any`,
     `@ts-ignore`, `@ts-expect-error`, `@ts-nocheck`;
   - `this`, `function` declarations or expressions (arrow functions only), `class`,
     generators, `async` / `await`, `with`, `debugger`, regular expressions, tagged templates,
     `new.target`, `import.meta`;
   - element access with a string key (`x["..."]`); numeric indices are fine;
   - any import other than `import type { … } from "opt/llm-heuristic"`, and any dynamic
     `import()`;
   - more code than the length cap.
3. **The checker has its own tests**, since a bug in it is an escape:
   - known escapes, each of which must be rejected: `constructor`, `__proto__`, `globalThis`,
     `eval`, `Function`, casts, `@ts-ignore`, dynamic `import()`, string-key element access,
     `this` in a `function`;
   - `random-lns`, `rins` and `relax-and-fix` written as LLM heuristics, each of which must
     pass. If one does not fit, the gap shows what the list is missing.

Both checks run when the search loop writes the file, before any solve, in about a second. A
file that fails is recorded with its errors, which go back to the LLM as feedback, and never
reaches a worker. The worker runs the check again before loading a file, so a file edited by
hand cannot skip it.

#### What the list allows

- **Language**: `const` / `let`, arrow functions and closures, `if` / `for` / `for…of` /
  `while`, arithmetic, comparisons and logic, array and object literals, destructuring, spread
  of arrays, template strings.
- **Globals**: `Math` (`abs`, `min`, `max`, `floor`, `ceil`, `round`, `sqrt`, `log`,
  `exp`, `pow`), `Number.isFinite`, `Number.isInteger`, `Infinity`, `NaN`, `Float64Array`,
  `Int32Array`, `Uint8Array`, `Map`, `Set`.
- **Members**: arrays and typed arrays: `length`, numeric index, `push`, `slice`, `fill`,
  `sort`, `map`, `filter`, `reduce`, `some`, `every`, `indexOf`, `includes`; `Map` /
  `Set`: `get`, `set`, `has`, `add`, `delete`, `size`, iteration.
- **Helper library** (`LlmHeuristicLib`, the second argument of `decide`):
  - `rng(seed)`: a seeded generator, the only source of randomness, so runs are reproducible;
  - `argsort`, `topK`, `quantile`, `sample(columns, ratio, rng)`;
  - `rowsOfColumn(column)`, `columnsOfRow(row)`;
  - `integerColumns`, `fractionality(values)`, `disagreement(incumbent, lp)`.

The list also steers the model: it shows what a good heuristic is made of (scores, ranks,
neighbourhoods) and offers nothing else. It grows by a person adding a declaration and a
helper, with a test.

#### What it does not cover

- Run time and memory: an infinite loop or a huge allocation passes the checks. The worker
  timeout handles both; the time `decide` takes counts toward the instance budget.
- An LLM heuristic shares the worker process with the trusted solve. It is safe only as long as
  the checker is right.

### 7.3 Optional backup: OS isolation

With the allowlist in place, an OS sandbox is defence in depth, not a requirement. The cheapest
is to start the existing worker under `bwrap` (it works here unprivileged; network checked
blocked), by putting its arguments in front of the worker command (`WorkerCommand` in
[`src/worker/process.ts`](../src/worker/process.ts)): no network; read-only repo, native library
and instances; writable solution files only; `opt.db`, the `.solu` file and the rest of the home
directory not mounted. Starting `bwrap` adds a few milliseconds per job.

Stronger options if the search ever runs code that cannot be checked this way: `decide` in its
own `bwrap`ed Bun process with `prlimit`, or in QuickJS (WASM) inside the worker, 10–50× slower.

## 8. Where LLM heuristics live

An LLM heuristic is a result of the search, like a solution file, not source code. It lives in the
data directory, and the LLM never edits the repository.

```
~/.opt/
  opt.db                  ← plus an `llm_heuristics` table
  solutions/
  llm-heuristics/
    <hash>.ts             ← one file per LLM heuristic, named by the hash of its content
```

- **Who writes it**: the search loop. It calls the model API, gets code back as text, writes
  `<hash>.ts` and records the row. The model gets no shell and no file access.
- **The row** in `llm_heuristics`: `hash`, `parent_hash` (the one it was changed from),
  `search_run`, model, code length, type-check result, train and validation scores. This is the
  search's family tree, queryable like everything else.
- **Jobs name it by hash**: `{ heuristic: "llm", llmHeuristic: "<hash>" }`. The sweep input hash
  covers parameters, so each LLM heuristic gets its own cached jobs and a rerun costs nothing.
- **Promotion**: only a winner a person decides to keep moves to `src/heuristics/` as a named
  heuristic in the registry, reviewed and committed like any other.

### 8.1 File format and type checking

Like `opt.sweeps.ts`, each file is a typed TypeScript module with a default export:

```ts
import type { LlmHeuristic } from "opt/llm-heuristic"

export default {
  needs: ["incumbent"],
  decide: ({ columns, incumbent, seed }) => {
    // ...
    return { fix, start: "incumbent" }
  },
} satisfies LlmHeuristic
```

- The types live in one file in the repo, `shared/llm-heuristic.ts`, with no imports of its own.
- The import is `import type`, which Bun erases, so at run time the file needs nothing else;
  the helper library arrives as the second argument of `decide`. `satisfies` gives the same checking as a
  `defineSweep`-style identity function without a run-time import.
- **Type check before any solve**: the search loop runs `effect-tsgo --noEmit` (already in
  `node_modules` through `ts-lint`) with a generated `tsconfig` that includes the file and maps
  `opt/llm-heuristic` to `shared/llm-heuristic.ts` through `paths`, with the repo's strict
  settings plus `noLib` (section 7.2). A file that fails is recorded with its errors, which go back to the LLM as feedback,
  and never reaches a worker. This costs about a second instead of minutes of solver time.
- **The syntax check** of section 7.2 runs at the same step.
- Together they are the allowlist: the type check alone catches mistakes, the two together
  keep the code to the allowed names.

## 9. Order of work

1. Data contract (`shared/llm-heuristic.ts`) and the fix-to-value native step; port
   `random-lns` to an LLM heuristic file and check it reproduces the 2026-12-04 numbers.
2. `llm-heuristics/` directory, `llm_heuristics` table, `llm` heuristic parameter, type-check step.
3. Allowlist: `noLib` declarations, syntax check, escape tests, decision check; `decide` run in
   the worker with its time counted.
4. Usable-instance filter, difficulty buckets, groups, saved split.
5. Search loop: screening, train scoring, feature-level feedback, validation tracking, stopping.
6. MIPLIB collection download, moving the search pool off the benchmark.
