import type { Html } from "effect/ui/html"

export interface SearchFieldProps<M> {
  readonly label: string
  readonly placeholder: string
  readonly value: string
  readonly onInput: (value: string) => M
}

export const SearchField = <M>(h: Html.H<M>, props: SearchFieldProps<M>) =>
  h.label.class("field field-grow").children(
    h.span.class("field-label").children(props.label),
    h.input
      .attrs({ type: "search", placeholder: props.placeholder, autocomplete: "off" })
      .value(props.value)
      .on("input", ({ value }) => props.onInput(value)),
  )
