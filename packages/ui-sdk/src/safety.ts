import { css } from "@ui-sdk/core"

const guestTags = [
  "article",
  "aside",
  "blockquote",
  "button",
  "caption",
  "code",
  "dd",
  "details",
  "div",
  "dl",
  "dt",
  "em",
  "fieldset",
  "figcaption",
  "figure",
  "footer",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "header",
  "hr",
  "kbd",
  "label",
  "legend",
  "li",
  "main",
  "mark",
  "menu",
  "nav",
  "ol",
  "output",
  "p",
  "pre",
  "section",
  "small",
  "span",
  "strong",
  "summary",
  "table",
  "tbody",
  "td",
  "tfoot",
  "th",
  "thead",
  "time",
  "tr",
  "ul",
] as const
type GuestTag = (typeof guestTags)[number]
const safeTags: ReadonlySet<string> = new Set(guestTags)

function validateTag(value: unknown): GuestTag {
  if (typeof value !== "string" || !safeTags.has(value)) {
    throw new TypeError("Unsupported guest element tag")
  }
  return value as GuestTag
}

const roles = new Set([
  "alert",
  "button",
  "checkbox",
  "combobox",
  "dialog",
  "group",
  "grid",
  "gridcell",
  "heading",
  "img",
  "list",
  "listbox",
  "listitem",
  "menu",
  "menubar",
  "menuitem",
  "menuitemcheckbox",
  "menuitemradio",
  "meter",
  "none",
  "option",
  "presentation",
  "progressbar",
  "radio",
  "radiogroup",
  "region",
  "row",
  "rowgroup",
  "scrollbar",
  "separator",
  "slider",
  "spinbutton",
  "status",
  "switch",
  "tab",
  "tablist",
  "tabpanel",
  "timer",
  "toolbar",
  "tooltip",
  "tree",
  "treeitem",
])

const ariaNames = new Set([
  "aria-autocomplete",
  "aria-busy",
  "aria-checked",
  "aria-colcount",
  "aria-colindex",
  "aria-colspan",
  "aria-current",
  "aria-description",
  "aria-disabled",
  "aria-expanded",
  "aria-haspopup",
  "aria-hidden",
  "aria-invalid",
  "aria-label",
  "aria-level",
  "aria-live",
  "aria-modal",
  "aria-multiline",
  "aria-multiselectable",
  "aria-orientation",
  "aria-placeholder",
  "aria-posinset",
  "aria-pressed",
  "aria-readonly",
  "aria-required",
  "aria-roledescription",
  "aria-rowcount",
  "aria-rowindex",
  "aria-rowspan",
  "aria-selected",
  "aria-setsize",
  "aria-sort",
  "aria-valuemax",
  "aria-valuemin",
  "aria-valuenow",
  "aria-valuetext",
])

function dataRecord(value: unknown): Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new TypeError("Expected guest attribute record")
  }
  return value as Record<string, unknown>
}

function safeStyle(value: unknown): string | undefined {
  const declarations: Record<string, string | number> = Object.create(null)
  let count = 0
  for (const [name, scalar] of Object.entries(dataRecord(value))) {
    if (scalar === undefined) {
      continue
    }
    // Limit values to plain CSS tokens, such as a color, length, or percentage.
    if (
      !/^--[a-z0-9-]+$/.test(name) ||
      !(
        (typeof scalar === "number" && Number.isFinite(scalar)) ||
        (typeof scalar === "string" && /^[a-zA-Z0-9#.%+ -]+$/.test(scalar))
      )
    ) {
      throw new TypeError("Invalid guest CSS custom property")
    }
    declarations[name] = scalar
    count += 1
  }
  return count > 0 ? css(declarations) : undefined
}

function validateAttrs(value: unknown, tag: GuestTag): Record<string, string> {
  const result: Record<string, string> = Object.create(null)
  if (tag === "button") {
    result.type = "button"
  }
  for (const [name, attr] of Object.entries(dataRecord(value))) {
    if (attr === undefined) {
      continue
    }
    if (name === "style") {
      const serialized = safeStyle(attr)
      if (serialized !== undefined) {
        result.style = serialized
      }
    } else if (name === "role" && typeof attr === "string" && roles.has(attr)) {
      result.role = attr
    } else if (name === "type" && tag === "button" && attr === "button") {
      result.type = attr
    } else if (
      (ariaNames.has(name) ||
        (/^data-[a-z][a-z0-9-]*$/.test(name) &&
          !/^data-(?:agent|slot|ui-sdk)(?:-|$)/.test(name))) &&
      (typeof attr === "string" ||
        typeof attr === "boolean" ||
        (typeof attr === "number" && Number.isFinite(attr)))
    ) {
      result[name] = String(attr)
    } else {
      throw new TypeError(`Invalid guest attribute ${name}`)
    }
  }
  return result
}

export { validateAttrs, validateTag }
export type { GuestTag }
