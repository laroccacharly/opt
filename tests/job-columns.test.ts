import { describe, expect, it } from "bun:test"
import { Array, Order, pipe, Struct } from "effect"

import { Job, defaultColumnIds, jobColumnSpecs } from "#shared"

describe("job columns", () => {
  // A field without a `column` annotation would silently be missing from the UI's table.
  it("gives every Job field a column", () => {
    expect(
      pipe(
        jobColumnSpecs,
        Array.map((spec) => spec.id),
        Array.sort(Order.String),
      ),
    ).toEqual(Array.sort(Struct.keys(Job.fields), Order.String))
  })

  it("leads with the locked instance column and shows it by default", () => {
    expect(jobColumnSpecs[0]?.id).toBe("instance")
    expect(defaultColumnIds).toContain("instance")
  })
})
