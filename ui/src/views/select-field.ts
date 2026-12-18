import { Array } from "effect"
import type { Html } from "effect/ui/html"

export interface SelectOption {
  readonly value: string
  readonly label: string
}

export interface SelectFieldProps<M> {
  readonly label: string
  readonly value: string
  readonly options: ReadonlyArray<SelectOption>
  readonly onChange: (value: string) => M
}

export const SelectField = <M>(h: Html.H<M>, props: SelectFieldProps<M>) =>
  h.label.class("field").children(
    h.span.class("field-label").children(props.label),
    h.select
      .value(props.value)
      .on("change", ({ value }) => props.onChange(value))
      .children(
        Array.map(props.options, (option) =>
          h.option.key(option.value).attr("value", option.value).children(option.label),
        ),
      ),
  )
