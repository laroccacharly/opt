import type { Html } from "effect/ui/html"

// A line of text where content would be: loading, empty or failed.
export const Notice = <M>(h: Html.H<M>, text: string) => h.p.class("empty").children(text)

export const OfflineNotice = <M>(h: Html.H<M>, text: string) =>
  h.p.class("empty is-offline").children(text)
