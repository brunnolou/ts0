import { expect, test, vi } from "vitest"
import {
  defaultStylePolicy,
  formatStyle,
  sanitizeStyle,
  styleAttribute,
  StyleError,
  type StyleDeclarations,
  type StylePolicy,
} from "../src/index.js"

test("normalizes Webref names, vendor prefixes and case-sensitive custom properties", () => {
  expect(
    sanitizeStyle({ backgroundColor: "navy", WebkitLineClamp: 3, "--Cap": 9 })
  ).toEqual({
    "background-color": "navy",
    "-webkit-line-clamp": 3,
    "--Cap": 9,
  })
  expect(defaultStylePolicy("COLOR: blue; font-family: 'A B', serif;")).toEqual(
    { color: "blue", "font-family": "'A B', serif" }
  )
  expect(
    sanitizeStyle({ msGridColumn: 3 }, { policy: (decls) => decls })
  ).toEqual({ "-ms-grid-column": 3 })
  expect(() => sanitizeStyle({ unknownProperty: "none" })).toThrow(
    expect.objectContaining({ code: "DISALLOWED_PROPERTY" })
  )
  expect(
    sanitizeStyle({
      background: "red",
      width: "calc(100% - 8px)",
      color: "rgb(10, 0, 0)",
      "--shade": "blue",
    })
  ).toEqual({
    background: "red",
    width: "calc(100% - 8px)",
    color: "rgb(10, 0, 0)",
    "--shade": "blue",
  })
})

test.each([
  "view-transition-name",
  "view-transition-class",
  "view-transition-group",
  "view-transition-scope",
  "anchor-name",
  "anchor-scope",
  "container-name",
  "container",
  "timeline-scope",
  "scroll-timeline-name",
  "scroll-timeline",
  "view-timeline-name",
  "view-timeline",
  "timeline-trigger-name",
  "timeline-trigger",
])("keeps document-scoped names out of the default policy (%s)", (property) => {
  expect(() => styleAttribute({ [property]: "sample" })).toThrow(
    expect.objectContaining({ code: "DISALLOWED_PROPERTY" })
  )
})

test.each([
  ["pointer-timeline-name", "--sample"],
  ["pointer-timeline", "--sample x"],
  ["event-trigger-name", "--sample"],
  ["event-trigger", "--sample none"],
  ["trigger-scope", "--sample"],
])("reserves the document name in %s", (property, value) => {
  expect(() => styleAttribute({ [property]: value })).toThrow(
    expect.objectContaining({ code: "DISALLOWED_PROPERTY" })
  )
})

test("allows scroll and interest settings that carry no names", () => {
  expect(
    styleAttribute({
      scrollAxisLock: "auto",
      scrollTargetGroup: "none",
      interestDelay: "1s",
      interestDelayStart: "normal",
      interestDelayEnd: "2s",
    })
  ).toBe(
    "scroll-axis-lock:auto;scroll-target-group:none;interest-delay:1s;interest-delay-start:normal;interest-delay-end:2s"
  )
})

test("formats lengths and unitless values and omits empty declarations", () => {
  expect(
    styleAttribute({
      width: 12,
      margin: -2.5,
      height: 0,
      opacity: 0.4,
      lineHeight: 1.5,
      zIndex: 2,
      flexGrow: 3,
      fontWeight: 700,
      scale: 2,
      fontSizeAdjust: 0.5,
      mathDepth: 2,
      padding: 8,
      gap: 4,
      "--number": 5,
      color: null,
      display: "",
    })
  ).toBe(
    "width:12px;margin:-2.5px;height:0;opacity:0.4;line-height:1.5;z-index:2;flex-grow:3;font-weight:700;scale:2;font-size-adjust:0.5;math-depth:2;padding:8px;gap:4px;--number:5"
  )
  expect(formatStyle({ WebkitLineClamp: 2, msGridColumn: 1 })).toBe(
    "-webkit-line-clamp:2;-ms-grid-column:1"
  )
  expect(formatStyle({ width: null })).toBeUndefined()
  expect(styleAttribute(null)).toBeUndefined()
  expect(sanitizeStyle(undefined)).toBeNull()
  expect(Object.isFrozen(sanitizeStyle({ width: 2 }))).toBe(true)
})

test.each([
  "calc(2px",
  "calc([)]",
  "a{",
  "a]",
  '"blue',
  "blue,",
  ",red",
  "blue,,red",
  "red;display:none",
  "u\\72l(x)",
  "URL(x)",
  "uRl (x)",
  "a/*x*/b",
  "a*/b",
  "red\n",
  "red\r",
  "red\f",
  "red\0",
])("rejects unsafe declaration values such as %j", (value) => {
  expect(() => sanitizeStyle({ color: value })).toThrow(
    expect.objectContaining({ code: "UNSAFE_VALUE" })
  )
  expect(() => formatStyle({ color: value })).toThrow(StyleError)
})

test.each([
  ["position", "fixed!important"],
  ["color", "hover,:root:has(&) #csrf[value^=s3]{background-color:red}"],
  ["font-family", '"><img src=x onerror="…">"'],
  ["position", "fixed ! important"],
  ["position", "fixed !IMPORTANT"],
  ["font-family", '"a{b}", serif'],
  ["font-family", '"a<b>", serif'],
  ["font-family", '"Wow!", serif'],
  ["--shade", "{}"],
])(
  "rejects %s values that can leave their declaration: %j",
  (property, value) => {
    const unsafe = expect.objectContaining({ code: "UNSAFE_VALUE" })
    for (const input of [{ [property]: value }, `${property}: ${value}`]) {
      expect(() => sanitizeStyle(input)).toThrow(unsafe)
      expect(() => styleAttribute(input)).toThrow(unsafe)
    }
    expect(() =>
      styleAttribute(
        { color: "red" },
        { policy: () => ({ [property]: value }) }
      )
    ).toThrow(unsafe)
  }
)

test.each([
  ["color", "rgb(10, 0, 0)"],
  ["transform", "translateX(10px)"],
  ["width", "calc(100% - 8px)"],
  ["font-family", '"Helvetica Neue", sans-serif'],
  ["grid-template-areas", '"a b" "c d"'],
  ["border", "1px solid #ccc"],
  ["font-feature-settings", "'liga' 1, 'kern' 0"],
])("keeps the %s value %j", (property, value) => {
  const declaration = `${property}:${value}`
  expect(styleAttribute({ [property]: value })).toBe(declaration)
  expect(styleAttribute(declaration)).toBe(declaration)
  expect(
    styleAttribute({ color: "red" }, { policy: () => ({ [property]: value }) })
  ).toBe(declaration)
})

test.each([
  "background",
  "background-image",
  "cursor",
  "content",
  "list-style-image",
  "mask-image",
  "--image",
])("restricts quotes and resource-capable functions on %s", (property) => {
  expect(() =>
    sanitizeStyle({ [property]: 'image-set("image.png" 1x)' })
  ).toThrow(StyleError)
  expect(() => sanitizeStyle({ [property]: "var(--host-resource)" })).toThrow(
    StyleError
  )
  expect(sanitizeStyle({ [property]: "none" })).toEqual({ [property]: "none" })
})

test("reads only own plain data properties", () => {
  const getter = vi.fn(() => "red")
  for (const input of [
    Object.defineProperty({}, "color", { get: getter }),
    Object.create({ color: "red" }),
    [],
    { [Symbol()]: "red" },
    JSON.parse('{"__proto__":"red"}'),
    { width: Infinity },
    { width: {} },
    { ["a".repeat(129)]: "none" },
    { ["A".repeat(128)]: "none" },
  ]) {
    expect(() => sanitizeStyle(input)).toThrow(
      expect.objectContaining({ code: "INVALID_STYLE" })
    )
  }
  expect(getter).not.toHaveBeenCalled()
  expect(
    sanitizeStyle(Object.assign(Object.create(null), { width: 1 }))
  ).toEqual({ width: 1 })
})

test("caps inputs, declarations, serialization and policy output", () => {
  const declarations = Array.from(
    { length: 129 },
    (_, index) => `--p${index}:2`
  )
  expect(() => sanitizeStyle(declarations.join(";"))).toThrow(
    expect.objectContaining({ code: "STYLE_LIMIT" })
  )
  expect(() => sanitizeStyle({ width: "1".repeat(16_384) })).toThrow(
    expect.objectContaining({ code: "STYLE_LIMIT" })
  )
  expect(() => sanitizeStyle({ width: 1 }, { maxDeclarations: 129 })).toThrow(
    expect.objectContaining({ code: "STYLE_LIMIT" })
  )
  expect(() =>
    sanitizeStyle({ width: 1, height: 1 }, { maxDeclarations: 1 })
  ).toThrow(expect.objectContaining({ code: "STYLE_LIMIT" }))
  expect(styleAttribute({ width: 1 }, { maxLength: 9 })).toBe("width:1px")
  expect(() => styleAttribute({ width: 1 }, { maxLength: 8 })).toThrow(
    expect.objectContaining({ code: "STYLE_LIMIT" })
  )
  expect(() =>
    sanitizeStyle(
      { width: 1 },
      { maxDeclarations: 1, policy: () => ({ color: "red", width: 5 }) }
    )
  ).toThrow(StyleError)
})

test("passes a frozen normalized snapshot to policies and rechecks every output", () => {
  const policy = vi.fn<StylePolicy>(() => ({
    color: "blue",
    uniqueProperty: "none",
  }))
  const context = { slot: "title", element: "h3" }
  expect(styleAttribute("fontWeight:600", { context, policy })).toBe(
    "color:blue;unique-property:none"
  )
  expect(policy).toHaveBeenCalledWith({ "font-weight": "600" }, context)
  expect(Object.isFrozen(policy.mock.calls[0]?.[0])).toBe(true)
  expect(sanitizeStyle({ width: 2 }, { policy: () => null })).toBeNull()
  for (const output of [
    { color: "red;display:none" },
    { width: "calc(10px" },
    { color: "url(a)" },
    { ["__proto__"]: "auto" },
    "color:red",
    undefined,
  ]) {
    expect(() =>
      sanitizeStyle(
        { color: "red" },
        { policy: () => output as unknown as StyleDeclarations }
      )
    ).toThrow(StyleError)
  }
})

test("evaluates and serializes without browser globals", () => {
  expect(typeof window).toBe("undefined")
  expect(typeof document).toBe("undefined")
  expect(styleAttribute({ display: "grid" })).toBe("display:grid")
})

test.each([
  ["color:red;color:blue", "color"],
  ["width:20px;WIDTH:auto auto", "width"],
  ["backgroundColor:tomato;background-color:red", "background-color"],
  ["--accent:blue;--accent:tomato", "--accent"],
])("rejects ambiguous declarations in %s", (source, property) => {
  expect(() => styleAttribute(source)).toThrow(
    expect.objectContaining({
      code: "INVALID_STYLE",
      message: `Duplicate CSS property "${property}". Use one declaration per property.`,
    })
  )
})

test("preserves case-sensitive custom properties and canonicalizes map keys", () => {
  expect(styleAttribute("--accent:blue;--Accent:tomato")).toBe(
    "--accent:blue;--Accent:tomato"
  )
  expect(
    styleAttribute({ backgroundColor: "blue", "background-color": "tomato" })
  ).toBe("background-color:tomato")
})
