import type { Html } from "effect/ui/html"

import { POLL_INTERVAL } from "../constants.ts"
import { formatInteger } from "./format.ts"

export interface ServerLoad {
  readonly running: number
  readonly queued: number
  readonly cores: number
}

export const ServerConnecting = <M>(h: Html.H<M>) => h.p.class("server-line").children("Connecting…")

export const ServerOffline = <M>(h: Html.H<M>) =>
  h.p.class("server-line is-offline").children(`Server unreachable, retrying every ${POLL_INTERVAL}`)

export const ServerOnline = <M>(h: Html.H<M>, load: ServerLoad) =>
  h.p.class("server-line").children(
    h.span.class("pulse"),
    `${formatInteger(load.running)} running on ${load.cores} cores, ${formatInteger(load.queued)} queued`,
  )
