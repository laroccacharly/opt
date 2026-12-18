import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"

// The wordmark, with the server's state beside it.
export const Masthead = <M, C extends View.Children<M>>(h: Html.H<M>, serverLine: C) =>
  h.header.class("masthead").children(h.h1.class("wordmark").children("opt"), serverLine)
