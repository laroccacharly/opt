import { Option } from "effect"

// The value a test expects to be set, read through rows that may be missing; throws to fail the test otherwise.
export const valueOf = <A>(option?: Option.Option<A>): A => Option.getOrThrow(option ?? Option.none())
