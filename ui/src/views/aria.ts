/** The value of a boolean `aria-*` attribute, which Html types as the strings "true" and "false". */
export const ariaBoolean = (value: boolean): "true" | "false" => {
  if (value) {
    return "true"
  }
  return "false"
}
