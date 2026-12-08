import {
  prop,
  type ComponentSchema,
  type PropSchema,
  type PropShape,
} from "@ts0/react"
import type { ComponentProps, ComponentType } from "react"

type CatalogPart = {
  component: ComponentType<any>
  schema: ComponentSchema
}

function parse(schema: PropSchema, value: unknown) {
  return typeof schema === "function" ? schema(value) : schema.parse(value)
}

type Keys<T> = T extends unknown ? keyof T : never

function part<C extends ComponentType<any>, P extends PropShape>(
  component: C,
  schema: Omit<ComponentSchema, "props"> & {
    props?: P &
      Record<Exclude<keyof P, Keys<ComponentProps<NoInfer<C>>>>, never>
  }
): CatalogPart {
  return { component, schema }
}

function literal<const T extends string | number | boolean | null>(
  expected: T
) {
  return (value: unknown) => {
    if (value !== expected) {
      throw new TypeError("Expected the literal value.")
    }
    return expected
  }
}

// Union alternatives validate already snapshotted values. Catalog-aware
// schemas such as prop.object cannot be invoked outside catalog validation.
function oneOf(...schemas: PropSchema[]) {
  return (value: unknown) => {
    for (const schema of schemas) {
      try {
        parse(schema, value)
        return value
      } catch {
        continue
      }
    }
    throw new TypeError("Expected one of the allowed values.")
  }
}

function arrayOf(item: PropSchema) {
  return (value: unknown) => {
    if (!Array.isArray(value)) {
      throw new TypeError("Expected an array.")
    }
    value.forEach((value) => parse(item, value))
    return value
  }
}

function tuple(...items: PropSchema[]) {
  return (value: unknown) => {
    if (!Array.isArray(value) || value.length !== items.length) {
      throw new TypeError("Expected a tuple of the declared length.")
    }
    items.forEach((item, index) => parse(item, value[index]))
    return value
  }
}

function recordOf(
  required: Readonly<Record<string, PropSchema>>,
  optional: Readonly<Record<string, PropSchema>>
) {
  return (value: unknown) => {
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
      throw new TypeError("Expected a record.")
    }
    for (const key of Object.keys(required)) {
      if (!Object.hasOwn(value, key)) {
        throw new TypeError("Missing required field.")
      }
    }
    for (const [key, field] of Object.entries(value)) {
      if (Object.hasOwn(required, key)) {
        parse(required[key]!, field)
      } else if (Object.hasOwn(optional, key)) {
        parse(optional[key]!, field)
      } else {
        throw new TypeError("Unknown record field.")
      }
    }
    return value
  }
}

function integer(min: number, max: number) {
  return (value: unknown) => {
    if (
      typeof value !== "number" ||
      !Number.isInteger(value) ||
      value < min ||
      value > max
    ) {
      throw new TypeError("Expected an integer in the supported range.")
    }
    return value
  }
}

function sliderValue(value: unknown) {
  if (
    (typeof value === "number" && Number.isFinite(value)) ||
    (Array.isArray(value) &&
      value.length > 0 &&
      value.every((item) => typeof item === "number" && Number.isFinite(item)))
  ) {
    return value as number | number[]
  }
  throw new TypeError("Expected a number or a nonempty array of numbers.")
}

const inputType = prop.optional(
  prop.enum(["text", "search", "email", "tel", "url", "password"])
)

export {
  arrayOf,
  inputType,
  integer,
  literal,
  oneOf,
  part,
  recordOf,
  sliderValue,
  tuple,
}
