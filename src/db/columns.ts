import { Array, Option, pipe, Record, Schema, String, Struct } from "effect"

import { JobRow } from "#shared/job"
import { type DecodedParameters, parameterKeys } from "#shared/parameters"

// Every Job field is a `jobs` column named after its key in snake_case.
export const columnName = (key: string): string => String.camelToSnake(key)

const selectColumn = (key: string): string => {
  const name = columnName(key)
  if (name === key) {
    return key
  }
  return `${name} AS ${key}`
}

export const JOB_SELECT_COLUMNS = pipe(Struct.keys(JobRow.fields), Array.map(selectColumn), Array.join(",\n  "))

// Any subset of a job's fields, to insert or update.
const JobFields = JobRow.mapFields(Struct.map(Schema.optionalKey))

export type JobFields = typeof JobFields.Type

const encodeJobFields = Schema.encodeSync(JobFields)

export const jobColumnValues = (fields: JobFields) => Record.mapKeys(encodeJobFields(fields), columnName)

// A job stores an unset parameter as null.
export const parameterFields = (parameters: DecodedParameters): JobFields =>
  Record.fromEntries(Array.map(parameterKeys, (key) => [key, Option.fromUndefinedOr(parameters[key])]))
