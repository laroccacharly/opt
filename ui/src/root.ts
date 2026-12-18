import { AppElementMissingError } from "./errors.ts"

export const appRoot = (): HTMLElement => {
  const root = document.getElementById("app")
  if (root === null) {
    throw new AppElementMissingError()
  }
  return root
}
