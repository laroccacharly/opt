import { DateTime, Effect } from "effect"

// The current time as an ISO string, the form the database stores times in.
export const nowIso: Effect.Effect<string> = DateTime.now.pipe(Effect.map(DateTime.formatIso))
