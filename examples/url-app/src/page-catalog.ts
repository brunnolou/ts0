import { defineCatalog, prop } from "@ts0/react"
import { styleAttribute, type StyleDeclarations } from "@ts0/style"

const layoutTags =
  `main article section aside nav header footer div span h1 h2 h3 h4 h5 h6
   p address blockquote figure figcaption strong em b i u s mark small sub sup
   abbr cite q dfn time del ins code pre kbd samp var ul ol li dl dt dd
   table caption thead tbody tfoot tr th td summary label`
    .trim()
    .split(/\s+/)
const voidTags = ["br", "wbr", "hr"]
const text = prop.optional(prop.string())
const bool = prop.optional(prop.boolean())
const commonProps = {
  className: text,
  title: text,
  lang: text,
  dir: prop.optional(prop.enum(["auto", "ltr", "rtl"])),
  "aria-label": text,
  "aria-hidden": prop.optional((value: unknown) => {
    if (typeof value !== "boolean" && value !== "true" && value !== "false") {
      throw new Error("Expected true or false.")
    }
    return value
  }),
  style: prop.optional((input: unknown) => {
    if (typeof input !== "object" || input === null || Array.isArray(input)) {
      throw new Error("Expected an inline style record.")
    }
    // styleAttribute checks every declaration and serializes numeric units.
    return { css: styleAttribute(input as StyleDeclarations) ?? "" }
  }),
}

const maxPageText = 256 * 1024
const catalog = defineCatalog({
  limits: { maxNodes: 4096, maxDepth: 64, maxTextLength: maxPageText },
  components: {
    ...Object.fromEntries(
      layoutTags.map((tag) => [tag, { props: commonProps, children: true }])
    ),
    ...Object.fromEntries(voidTags.map((tag) => [tag, { props: commonProps }])),
    details: { props: { ...commonProps, open: bool }, children: true },
    form: {
      props: { ...commonProps, onSubmit: prop.optional(prop.action()) },
      children: true,
    },
    button: {
      props: {
        ...commonProps,
        type: prop.optional(prop.enum(["button", "submit"])),
        disabled: bool,
        onClick: prop.optional(prop.action()),
      },
      children: true,
    },
    input: {
      props: {
        ...commonProps,
        type: prop.optional(prop.enum(["text"])),
        value: text,
        placeholder: text,
        disabled: bool,
        onChange: prop.optional(prop.action(prop.string())),
      },
    },
  },
})

export { catalog, layoutTags, maxPageText, voidTags }
