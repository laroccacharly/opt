# Running opt jobs on Cloudflare: a stateless cloud

Status: not planned. This note records a direction we could try. The alternative is to keep opt on a single
machine (a dedicated-vCPU Hetzner server, `ccx33`/`ccx43`, run by `Hetzner.Server` + `Hetzner.Service` with a
Docker `context` and a `Hetzner.Volume` at `OPT_PATH`).

## Why consider it

A MIPLIB sweep is ~240 independent single-threaded jobs (8 s solver limit, 60 s job cap). On Cloudflare every
job could run in its own container at once, so a sweep would take about one job's time limit instead of
`jobs / cores`. Cost would be low: roughly 2k jobs × ~20 s of 1 vCPU comes to about $1 at list prices. Check
current pricing before relying on that.

## The idea: state stays on the host

The cloud only computes. Each job sends everything the solve needs in one request and gets the metrics (and
the solution, if asked) back in the response. The cloud keeps no results: no D1, no job tables, no workflows.

Everything that holds state stays where it is today:

- `~/.opt/opt.db` (SQLite) stays the only source of truth.
- The `WorkerPool`, the `PhaseGate` (phase 1 source sweeps before phase 2), `refreshRelativeMetrics`, reports,
  CSV export, the CLI and `opt serve` are unchanged.
- `~/.opt/data/miplib` and `~/.opt/solutions` stay on the host.

This fits how a worker already works. `src/worker/entry.ts` reads a JSON `WorkerRequest` on stdin and prints
`WorkerMetrics` on stdout. The cloud version is the same contract over HTTP.

## Mapping

| opt today | Stateless cloud |
|---|---|
| `spawnWorker` starts a local bun process per job | A `RemoteWorker` POSTs the job to a Worker and waits for the response |
| Worker process (bun + HiGHS via FFI) | `Cloudflare.Container` running the same `solveJob` behind a `/solve` endpoint. `standard-2` (1 vCPU, 6 GiB) matches `threads: 1`. |
| `WorkerPool` with `maxCores` | Unchanged; `maxCores` raised (e.g. 240) for the remote backend, since each job is only an open connection on the host |
| `PhaseGate` | Unchanged |
| `opt.db`, solutions, MIPLIB files | Unchanged, on the host |

## Changes to the solve path

`solveJob` touches the file system in three places. Each moves to the host:

1. **The instance.** It reads the `.mps` from `request.path`. The request carries the instance instead (see
   the instance cache below).
2. **Source solutions.** `readSourceResult` reads the saved vectors of the RINS and random LNS sources. The
   host reads them and puts them in the request (median ~27 KB, largest ~3 MB).
3. **Writing the solution.** With `writeSolution`, the response carries the vectors and the host writes the
   file with `writeSolutionFile`.

So `solveJob` becomes a pure function from bytes to metrics plus vectors. The local process worker uses the
same function, with the host doing the reads and writes on either side, so local runs and tests keep one code
path.

## One connection per job

The host holds the HTTP request open for the whole job. A job is capped at 60 s, a Worker keeps a request
alive while the client stays connected, and a few hundred idle sockets cost bun nothing.

- **Timeout.** The host's timeout now includes cold start and transfer, so give `jobTimeLimitSec` some slack
  for the remote backend. The solver's own time limit stays the measure that counts.
- **Retries.** A job has no side effect in the cloud, so a dropped connection, an evicted container or a 5xx
  is retried as is (a few attempts with backoff). A retry only costs the job's compute again.
- **Errors.** A solver failure comes back as a typed error in the response body and is recorded like a local
  `WorkerExitError`. A transport failure (after retries) gets its own error in `src/errors.ts`.

## Instance cache

`~/.opt/data/miplib` is 610 MB (median instance ~0.5 MB, largest ~81 MB). Uploading every instance with
every job means ~600 MB per sweep. Instead, keep an R2 bucket keyed by the instance's sha256:

- The request names the instance by hash.
- If the bucket lacks it, the Worker answers so, the host uploads the file once, then retries the job.
- The Worker streams the file from R2 to the container.

The cache is disposable: wiping it loses nothing, only costs re-uploads. It is the one thing kept in the
cloud, and it holds inputs, never results.

## Cloudflare side (alchemy)

- **Worker.** Checks a shared secret header (or a Cloudflare Access service token), resolves the instance
  from R2, forwards the request to a container, streams the response back.
- **Container.** A Dockerfile based on `oven/bun:1` that installs cmake/ninja, builds `native/` (HiGHS + the
  bridge), and runs the `/solve` entrypoint. Either `Container.make({ main, runtime: "bun", dockerfile })`
  or a plain `context` image. Check how the shared library from `src/ffi/load.ts` ends up in the image.
  `maxInstances` caps how many run at once; `sleepAfter` lets a warm container take the next job.
- **R2.** The instance cache only.
- Name every resource explicitly, so `alchemy deploy --adopt` can find it.

## Testing before deploying

`alchemy dev` emulates the Worker in workerd, R2 with its local simulator, and Containers as real Docker
containers (built for amd64). Local resource ids are `dev:`-prefixed, which proves no cloud call ran.

The same stack can be tested from `bun test` with `Test.make({ providers: Cloudflare.providers(), dev: true })`
(or `ALCHEMY_DEV=1`): `beforeAll(deploy(Stack))` boots it locally and the tests run a sweep through the pool
with the `RemoteWorker` pointed at its localhost `url`. Alchemy's own
`packages/integration-tests/test/Cloudflare/Container/LocalContainer*.test.ts` show the pattern.

Limits of the local check:

- Container sizing (`vcpu`, `instanceType`) is not applied to Docker locally, so it checks wiring, not timings.
- The first boot builds the image and can take minutes, so this would be its own suite (like `test:miplib`),
  outside the 20 s budget of the regular tests.
- Cold starts, instance limits and real egress only show up once deployed.
- Docker must be running and usable by the user.

## Risks

- **Timing noise.** Cloudflare does not promise dedicated vCPUs. With an 8 s solver limit, results may vary
  more between runs than on one dedicated box. Running the same sweep twice would measure it.
- **4 vCPU per container at most.** Fine for single-threaded jobs, not for large multi-thread runs.
- **Cold starts and uploads.** Each cold container pays a few seconds of startup, and a first run uploads
  the instances to the cache.
- **Concurrency limits.** Check the account's container limits before assuming a sweep runs in one wave.
- **The host must stay up.** Results land only while the host holds the connection; a sleeping laptop means
  retries.

## LLM heuristic search

With the stateless cloud, an LLM heuristic (see `llm-heuristic-search.md`) can travel with the request and
run in a throwaway container instead of on the host. That is a stronger boundary than the allowlist alone.

## First steps, if we try it

1. Make `solveJob` take bytes and return vectors, with the host doing the file I/O. Existing tests should
   keep passing.
2. Add a `RemoteWorker` behind the same interface as `spawnWorker`.
3. A minimal alchemy stack (Worker + Container, no R2 yet) that solves `tests/toy-mip.mps` under `dev: true`.
4. Add the R2 instance cache, then run the `toy-example` sweep, then a MIPLIB sweep.
