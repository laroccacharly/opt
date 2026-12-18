import { defineSweep } from "#shared/sweep"

// Shared by every sweep for now: bump it to rerun them all.
const version = "v3"

// The budget every miplib sweep runs with.
const shared = { threads: 1, timeLimitSec: 8, jobTimeLimitSec: 60, version } as const

const relaxAndFix = { ...shared, heuristic: "relax-and-fix", fixingRatio: 0.8 } as const

export default [
  defineSweep({
    id: "toy-example",
    name: "Toy models, relaxed and not",
    models: [{ path: "tests/toy-mip.mps" }, { path: "tests/toy-lp.mps" }],
    parameters: [
      { relax: false, version },
      { relax: true, version },
    ],
  }),
  defineSweep({
    id: "miplib",
    name: "baseline",
    models: "miplib",
    parameters: shared,
  }),
  defineSweep({
    id: "miplib-relax",
    name: "relax",
    models: "miplib",
    parameters: { ...shared, relax: true, writeSolution: true },
  }),
  // Stops HiGHS at its first feasible solution and saves it: the "incumbent" data source.
  defineSweep({
    id: "miplib-first-feasible",
    name: "first feasible",
    models: "miplib",
    parameters: { ...shared, maxImprovingSols: 1, writeSolution: true },
  }),
  defineSweep({
    id: "miplib-relax-and-fix",
    name: "relax-and-fix",
    models: "miplib",
    // One seed of the random sample, to keep the sweep to one run per instance.
    parameters: { ...relaxAndFix, seed: 0 },
  }),
  defineSweep({
    id: "miplib-relax-and-fix-lp-rank",
    name: "relax-and-fix, lp-rank",
    models: "miplib",
    parameters: { ...relaxAndFix, selection: "lp-rank" },
  }),
  // Reads the "lp" and "incumbent" sources: fixes the columns both leave at zero.
  defineSweep({
    id: "miplib-rins",
    name: "RINS",
    models: "miplib",
    parameters: { ...shared, heuristic: "rins" },
  }),
  // Reads the "incumbent" source: fixes a seeded sample of the integer columns it leaves at zero.
  defineSweep({
    id: "miplib-random-lns",
    name: "random LNS",
    models: "miplib",
    parameters: { ...shared, heuristic: "random-lns", fixingRatio: 0.8, seed: 0 },
  }),
]
