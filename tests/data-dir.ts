import { afterAll } from "bun:test"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

// Preloaded before any test file, so `src/paths.ts` reads a scratch OPT_PATH: tests write
// solution files under fixed source sweep ids such as `miplib-relax`, which must never touch the
// real data. OPT_TEST_PATH points the suites that need real data (MIPLIB) at it.
const realDataDir = process.env["OPT_TEST_PATH"] ?? ""

const scratchDataDir = (): string => {
  const dir = mkdtempSync(join(tmpdir(), "opt-test-data-"))
  // In a preload file, this runs once after every test file.
  afterAll(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

const testDataDir = (): string => {
  if (realDataDir === "") {
    return scratchDataDir()
  }
  return realDataDir
}

process.env["OPT_PATH"] = testDataDir()
