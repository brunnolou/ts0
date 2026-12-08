import ts from "typescript"
import { hostProps } from "./catalog-metadata.mjs"

const { TypeFlags } = ts
const commonProps =
  "aria-description aria-label className dir lang title".split(" ")
const nativeControls = new Set(
  "autoComplete cols disabled inputMode maxLength minLength placeholder readOnly required rows spellCheck".split(
    " "
  )
)
const urlProps = new Set(["href", "src"])
const hostValueProps = new Set(
  "capture container enterKeyHint file finalFocus initialFocus nonce popoverTarget render style".split(
    " "
  )
)

function sdkProperty(symbol) {
  return symbol.declarations?.some((node) => {
    if (!/\/@ui-sdk\/(core|react)\//.test(node.getSourceFile().fileName)) {
      return false
    }
    // Some generated upstream declarations spell out the inherited DOM props.
    const members = node.parent.members
    return !(
      ts.isTypeLiteralNode(node.parent) &&
      members.some(
        (member) => member.name?.getText() === "dangerouslySetInnerHTML"
      )
    )
  })
}

function ignored(name) {
  return (
    hostProps.has(name) ||
    hostValueProps.has(name) ||
    /^(?:aria-|form[A-Z]|src[A-Z]|dangerously|ref$)/.test(name)
  )
}

function arms(type) {
  return type.isUnion() ? type.types : [type]
}

function unionShape(variants) {
  const members = []
  let nullable = false
  for (const shape of variants) {
    if (shape.kind === "nullable") {
      nullable = true
      members.push(shape.inner)
    } else if (shape.kind === "null") {
      nullable = true
    } else {
      members.push(shape)
    }
  }
  const flat = members.flatMap((item) =>
    item.kind === "union" ? item.members : [item]
  )
  const literals = flat.filter(
    (item) => item.kind === "literal" || item.kind === "enum"
  )
  const others = flat.filter((item) => !literals.includes(item))
  const strings = new Set(
    literals.flatMap((item) =>
      item.kind === "enum"
        ? item.values
        : typeof item.value === "string"
          ? [item.value]
          : []
    )
  )
  if (strings.size && !others.some((item) => item.kind === "string")) {
    others.push({ kind: "enum", values: [...strings].sort() })
  }
  const booleans = literals.filter((item) => typeof item.value === "boolean")
  if (!others.some((item) => item.kind === "boolean")) {
    if (
      booleans.some((item) => item.value) &&
      booleans.some((item) => !item.value)
    ) {
      others.push({ kind: "boolean" })
    } else {
      others.push(...booleans)
    }
  }
  if (!others.some((item) => item.kind === "number")) {
    others.push(...literals.filter((item) => typeof item.value === "number"))
  }
  const unique = [
    ...new Map(others.map((item) => [JSON.stringify(item), item])).values(),
  ]
  if (unique.length === 0) {
    return nullable ? { kind: "null" } : undefined
  }
  const inner =
    unique.length === 1 ? unique[0] : { kind: "union", members: unique }
  return nullable ? { kind: "nullable", inner } : inner
}

function schemaFor(type, checker, active = new Map(), recursive = new Map()) {
  const shape = (item) => schemaFor(item, checker, active, recursive)
  if (type.flags & TypeFlags.Substitution) {
    return shape(type.baseType)
  }
  if (type.flags & TypeFlags.TypeParameter) {
    const fallback = type.getDefault()
    return fallback && shape(fallback)
  }
  if (type.flags & TypeFlags.Boolean) {
    return { kind: "boolean" }
  }
  if (type.isUnion()) {
    return unionShape(type.types.map(shape).filter(Boolean))
  }
  if (
    type.flags & TypeFlags.String ||
    (type.isIntersection() &&
      type.types.some((item) => item.flags & TypeFlags.String) &&
      type.types.every(
        (item) =>
          item.flags & TypeFlags.String ||
          !checker.getPropertiesOfType(item).length
      ))
  ) {
    return { kind: "string" }
  }
  if (type.flags & TypeFlags.Number) {
    return { kind: "number" }
  }
  if (type.flags & TypeFlags.Null) {
    return { kind: "null" }
  }
  if (
    type.flags &
    (TypeFlags.StringLiteral |
      TypeFlags.NumberLiteral |
      TypeFlags.BooleanLiteral)
  ) {
    const value =
      type.flags & TypeFlags.BooleanLiteral
        ? checker.typeToString(type) === "true"
        : type.value
    return { kind: "literal", value }
  }
  if (checker.isArrayType(type)) {
    const inner = shape(checker.getTypeArguments(type)[0])
    return inner && { kind: "array", inner }
  }
  if (checker.isTupleType(type)) {
    const members = checker.getTypeArguments(type).map(shape)
    if (
      members.every(Boolean) &&
      members.length === type.target.minLength &&
      !type.target.hasRestElement
    ) {
      return { kind: "tuple", members }
    }
    return
  }
  if (
    !(type.flags & TypeFlags.Object || type.isIntersection()) ||
    type.getCallSignatures().length ||
    type.getConstructSignatures().length ||
    checker.getIndexInfosOfType(type).length
  ) {
    return
  }

  const symbols = checker.getPropertiesOfType(type)
  if (!symbols.length || !symbols.every(sdkProperty)) {
    return
  }
  const known = recursive.get(type)
  if (known) {
    return { kind: "reference", name: known.name }
  }
  const ref = active.get(type)
  if (ref) {
    if (!ref.name) {
      const typeName = type.aliasSymbol?.name ?? type.symbol?.name
      const stem = `parse${/^[A-Z][A-Za-z0-9]+$/.test(typeName) ? typeName : "Record"}`
      const names = new Set([
        ...Array.from(active.values(), (entry) => entry.name),
        ...Array.from(recursive.values(), (entry) => entry.name),
      ])
      ref.name = stem
      for (let suffix = 2; names.has(ref.name); suffix++) {
        ref.name = stem + suffix
      }
    }
    return { kind: "reference", name: ref.name }
  }
  active.set(type, {})
  const fields = []
  for (const symbol of symbols) {
    const key = symbol.name
    const optional = Boolean(symbol.flags & ts.SymbolFlags.Optional)
    const field = checker.getTypeOfSymbol(symbol)
    let inner
    if (key === "name" || !ignored(key)) {
      if (urlProps.has(key)) {
        inner = { kind: key === "src" ? "resource" : "url" }
      } else if (key === "value" && field.flags & TypeFlags.Unknown) {
        // List data may carry opaque host values. Guests use its string IDs.
        inner = { kind: "string" }
      } else {
        inner = shape(field)
      }
    }
    if (inner) {
      fields.push({ key, optional, inner })
    } else if (!optional) {
      active.delete(type)
      return
    }
  }
  const { name } = active.get(type)
  active.delete(type)
  if (!fields.length) {
    return
  }
  const record = { kind: "record", fields }
  if (name) {
    recursive.set(type, { name, record })
    return { kind: "reference", name }
  }
  return record
}

function dataShape(type, checker, recursive) {
  const result = schemaFor(type, checker, new Map(), recursive)
  return result?.kind === "null" ? undefined : result
}

function propShape(symbol, checker, recursive, control) {
  const name = symbol.name
  if (name === "children" || (!commonProps.includes(name) && ignored(name))) {
    return
  }
  const allowedNative =
    commonProps.includes(name) || (control && nativeControls.has(name))
  if (!allowedNative && !sdkProperty(symbol) && name !== "href") {
    return
  }
  const type = checker.getTypeOfSymbol(symbol)
  if (name === "dir") {
    return { kind: "enum", values: ["ltr", "rtl", "auto"] }
  }
  if (urlProps.has(name)) {
    return name === "href" ? { kind: "url" } : undefined
  }

  if (/^on[A-Z]/.test(name)) {
    const alternatives = arms(type).filter(
      (arm) => !(arm.flags & TypeFlags.Undefined)
    )
    const signatures = alternatives.flatMap((arm) => arm.getCallSignatures())
    if (
      signatures.length !== alternatives.length ||
      !signatures.every(
        (signature) => signature.getReturnType().flags & TypeFlags.Void
      )
    ) {
      return
    }
    const first = signatures.map((signature) => signature.parameters[0])
    if (first.every((parameter) => parameter === undefined)) {
      return { kind: "action" }
    }
    const payloads = first.map(
      (parameter) =>
        parameter &&
        dataShape(checker.getTypeOfSymbol(parameter), checker, recursive)
    )
    if (payloads.every(Boolean)) {
      return { kind: "action", inner: unionShape(payloads) }
    }
    return
  }
  return dataShape(type, checker, recursive)
}

function admitsChildren(symbol, checker) {
  return (
    symbol != null &&
    arms(checker.getTypeOfSymbol(symbol)).some((type) =>
      Boolean(
        type.flags & (TypeFlags.String | TypeFlags.Number | TypeFlags.BigInt)
      )
    )
  )
}

function schemaSource(shape, parser = false) {
  const nested = (inner) => schemaSource(inner, parser)
  switch (shape.kind) {
    case "string":
    case "number":
    case "boolean":
      return `prop.${shape.kind}()`
    case "enum":
      return `prop.enum(${JSON.stringify(shape.values)})`
    case "null":
      return "literal(null)"
    case "literal":
      return `literal(${JSON.stringify(shape.value)})`
    case "url":
      return "prop.safeUrl()"
    case "resource":
      return "prop.safeUrl({ schemes: [] })"
    case "array":
      return `${parser ? "arrayOf" : "prop.array"}(${nested(shape.inner)})`
    case "nullable":
      return parser
        ? `oneOf(literal(null), ${nested(shape.inner)})`
        : `prop.nullable(${nested(shape.inner)})`
    case "union":
      return `oneOf(${shape.members.map((member) => schemaSource(member, true)).join(", ")})`
    case "tuple":
      return `tuple(${shape.members.map((member) => schemaSource(member, true)).join(", ")})`
    case "record":
      return parser
        ? `recordOf({${shape.fields
            .filter((field) => !field.optional)
            .map(
              (field) => `${JSON.stringify(field.key)}: ${nested(field.inner)}`
            )
            .join(",")}}, {${shape.fields
            .filter((field) => field.optional)
            .map(
              (field) => `${JSON.stringify(field.key)}: ${nested(field.inner)}`
            )
            .join(",")}})`
        : `prop.object({${shape.fields.map((field) => `${JSON.stringify(field.key)}: ${field.optional ? `prop.optional(${nested(field.inner)})` : nested(field.inner)}`).join(",")}})`
    case "reference":
      return `(value: unknown) => ${shape.name}(value)`
    case "action":
      return `prop.action(${shape.inner ? nested(shape.inner) : ""})`
    default:
      throw new Error(`Unsupported schema kind ${shape.kind}`)
  }
}

export { admitsChildren, commonProps, propShape, schemaSource }
