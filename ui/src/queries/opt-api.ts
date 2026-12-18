import { OptRequestError } from "#shared"

export const requestFailed = (endpoint: string) => (cause: unknown) =>
  new OptRequestError({ endpoint, cause: String(cause) })
