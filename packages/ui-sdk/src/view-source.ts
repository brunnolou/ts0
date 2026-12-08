import { Ts0Error } from "@ts0/core"
import type { Limits } from "@ts0/core"
import { jsxElements } from "@ts0/core/source"
import { guestSdkModule } from "./guest-sdk.js"
import { validateTag } from "./safety.js"
import type { GuestTag } from "./safety.js"

type Token = { text: string; start: number }
type Registration = {
  readonly alias: string
  readonly factory: string
  readonly tags: Readonly<Record<string, GuestTag>>
  readonly offset: number
  readonly end: number
}

const identifier = /^[A-Za-z_$][\w$]*$/
const componentName = /^[A-Z][\w$]*$/
const slotName = /^[a-z][a-zA-Z0-9]*(?:-[a-zA-Z0-9]+)*$/
const word = /[A-Za-z0-9_$]+/y
const whitespace = /\s+/y
const fragmentOpen = /<\s*>/y
const fragmentClose = /<\/\s*>/y
const maxRegistrations = 16
const maxParts = 64

function point(source: string, offset: number) {
  const lines = source.slice(0, offset).split(/\r\n|[\r\n\u2028\u2029]/)
  return {
    line: lines.length,
    column: lines.at(-1)!.length + 1,
  }
}

function invalid(source: string, offset: number, message: string): never {
  throw new Ts0Error("INVALID_INPUT", message, point(source, offset))
}

function tokensOutsideJsx(source: string, limits?: Limits): Token[] {
  const jsx = new Map(
    jsxElements(source, { jsx: true, limits }).map(({ start, end }) => [
      start,
      end,
    ])
  )
  const tokens: Token[] = []
  let index = 0

  function quoted(quote: string): void {
    index++
    while (index < source.length) {
      const current = source[index++]!
      if (current === "\\") {
        index++
      } else if (current === quote) {
        return
      } else if (quote === "`" && current === "$" && source[index] === "{") {
        index++
        expression()
      }
    }
  }

  function consume(delimiter: RegExp): boolean {
    delimiter.lastIndex = index
    if (!delimiter.test(source)) {
      return false
    }
    index = delimiter.lastIndex
    return true
  }

  function fragment(): void {
    let depth = 1
    while (index < source.length && depth > 0) {
      const named = jsx.get(index)
      if (named !== undefined) {
        index = named
      } else if (consume(fragmentClose)) {
        depth--
      } else if (source[index] === "{") {
        index++
        expression()
      } else if (consume(fragmentOpen)) {
        depth++
      } else {
        index++
      }
    }
  }

  let interpolations = 0
  function expression(): void {
    if (++interpolations > 64) {
      invalid(source, index, "Guest registration syntax is too deeply nested.")
    }
    let braces = 1
    while (index < source.length && braces > 0) {
      const token = next()
      if (token?.text === "{") {
        braces++
      } else if (token?.text === "}") {
        braces--
      }
    }
    interpolations--
  }

  function next(): Token | undefined {
    const start = index
    const named = jsx.get(start)
    if (named !== undefined) {
      index = named
      return { text: "<jsx>", start }
    }
    const current = source[index]!
    if (consume(fragmentOpen)) {
      fragment()
      return { text: "<jsx>", start }
    }
    if (source.startsWith("//", index)) {
      index += 2
      while (
        index < source.length &&
        !/[\r\n\u2028\u2029]/.test(source[index]!)
      ) {
        index++
      }
      return
    }
    if (source.startsWith("/*", index)) {
      const end = source.indexOf("*/", index + 2)
      if (end === -1) {
        invalid(source, index, "Unterminated registration comment.")
      }
      index = end + 2
      return
    }
    if (consume(whitespace)) {
      return
    }
    if (current === '"' || current === "'" || current === "`") {
      quoted(current)
    } else {
      word.lastIndex = index
      index = word.test(source) ? word.lastIndex : index + 1
    }
    return { text: source.slice(start, index), start }
  }

  while (index < source.length) {
    const token = next()
    if (token !== undefined) {
      tokens.push(token)
    }
  }
  return tokens
}

function literal(token: string | undefined): string | undefined {
  return token?.[0] === '"' || token?.[0] === "'"
    ? token.slice(1, -1)
    : undefined
}

function inspectRegistrations(source: string, limits?: Limits): Registration[] {
  const tokens = tokensOutsideJsx(source, limits)
  const at = (index: number) => tokens[index]?.text
  const registered: Registration[] = []
  const bindings = new Map<string, number>()
  let start = -1
  for (let i = 0; i < tokens.length; i++) {
    if (at(i) === "{") {
      start = i
    }
    if (
      at(i) !== "from" ||
      at(i - 1) !== "}" ||
      literal(at(i + 1)) !== guestSdkModule
    ) {
      continue
    }
    if (at(start - 1) !== "import") {
      continue
    }
    for (let k = start + 1; k < i - 1; k++) {
      if (at(k) === "createParts" && (at(k - 1) === "{" || at(k - 1) === ",")) {
        const bindingIndex = at(k + 1) === "as" ? k + 2 : k
        bindings.set(at(bindingIndex)!, bindingIndex)
      }
    }
  }
  let partCount = 0
  for (let i = 0; i < tokens.length; i++) {
    const binding = at(i)!
    const importIndex = bindings.get(binding)
    if (importIndex === undefined || i === importIndex) {
      continue
    }
    const offset = tokens[i]!.start
    const alias = at(i - 2) ?? ""
    const factory = at(i + 2) ?? ""
    if (
      at(i - 3) !== "const" ||
      at(i - 1) !== "=" ||
      at(i + 1) !== "(" ||
      at(i + 3) !== "," ||
      at(i + 4) !== "{" ||
      !componentName.test(alias) ||
      !identifier.test(factory)
    ) {
      invalid(
        source,
        offset,
        "Expected const Name = createParts(exportedFactory, { root: 'div', ... })."
      )
    }
    const tags: Record<string, GuestTag> = Object.create(null)
    let k = i + 5
    while (at(k) !== "}") {
      const key = literal(at(k)) ?? at(k) ?? ""
      const tag = literal(at(k + 2))
      if (
        !slotName.test(key) ||
        Object.hasOwn(tags, key) ||
        at(k + 1) !== ":" ||
        tag === undefined
      ) {
        invalid(
          source,
          offset,
          "Expected distinct literal slot names and tags."
        )
      }
      try {
        tags[key] = validateTag(tag)
      } catch {
        invalid(source, tokens[k + 2]!.start, "Unsupported guest element tag.")
      }
      k += 3
      if (at(k) === ",") {
        k++
      } else if (at(k) !== "}") {
        invalid(source, offset, "Expected a literal slot tag record.")
      }
      if (++partCount > maxParts) {
        invalid(source, offset, "Too many guest parts in this view.")
      }
    }
    if (at(k + 1) !== ")" || !Object.hasOwn(tags, "root")) {
      invalid(source, offset, "Guest parts require a literal root tag.")
    }
    if (registered.length >= maxRegistrations) {
      invalid(source, offset, "Too many guest primitive registrations.")
    }
    registered.push({
      alias,
      factory,
      tags,
      offset,
      end: tokens[k + 1]!.start + 1,
    })
  }
  return registered
}

export { inspectRegistrations, point }
export type { Registration }
