# opt

A framework for running long jobs as reproducible experiments, applied to benchmarking MIP heuristics on [MIPLIB 2017](https://miplib.zib.de/).

You declare experiments as sweeps in `opt.sweeps.ts`: a set of models crossed with solver and heuristic parameters. Each job gets an ID hashed from its config, so `opt sweep plan` shows what changed, `opt sweep apply` runs only the missing jobs, and `opt sweep prune` removes jobs no sweep declares anymore. A sweep can read the output of another sweep, such as an LP relaxation or a first feasible solution.

A background service runs the jobs in a worker pool, stores the results in SQLite, and serves a web UI to compare runs: primal gap, solve time, histograms, and per-instance comparisons.

The engine is [HiGHS](https://highs.dev/), called through a small C bridge. The built-in heuristics are relax-and-fix, RINS and random LNS. The plumbing is generic, so other datasets or kinds of long jobs can be added.

## Demo

[![opt demo](https://img.youtube.com/vi/_3Wu7qABsfs/maxresdefault.jpg)](https://youtu.be/_3Wu7qABsfs)

## Requirements

- [Bun](https://bun.sh)
- CMake 3.24+, Ninja and a C/C++ compiler, to build the HiGHS bridge
- Linux with systemd, for the background service

## Installation

```sh
bun install
bun run compile          # build native/build/libopt.so with HiGHS
bun opt miplib setup     # download the MIPLIB 2017 benchmark set
bun opt service install  # start the job runner and web UI
bun opt sweep apply      # submit the sweeps in opt.sweeps.ts
```

Data lives in `~/.opt`, or in `$OPT_PATH` when set.

## License

MIT
