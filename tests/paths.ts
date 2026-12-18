const fixturePath = (relative: string): string => Bun.fileURLToPath(new URL(relative, import.meta.url))

// The fixtures the tests read, in one place.
export const toyLpPath = fixturePath("toy-lp.mps")
export const toyMipPath = fixturePath("toy-mip.mps")
export const missingMpsPath = fixturePath("does-not-exist.mps")
export const missingLibPath = fixturePath("does-not-exist-libopt.so")
export const fakeWorkerPath = fixturePath("fake-worker.ts")
export const sharedSweepModulePath = fixturePath("../shared/sweep.ts")
