import { describe, expect, it } from "vitest"
import { semanticHtmlTags } from "../src/semantic-html.js"
import { validateAttrs, validateTag } from "../src/safety.js"

describe("primitive rendering boundary", () => {
  it.each(semanticHtmlTags)("admits %s", (tag) => {
    expect(validateTag(tag)).toBe(tag)
  })
  it.each(["form", "iframe", "script", "style", "svg", "object"])(
    "rejects %s",
    (tag) => {
      expect(() => validateTag(tag)).toThrow()
    }
  )
  it.each([
    "onClick",
    "id",
    "href",
    "src",
    "tabindex",
    "ref",
    "aria-unknown",
    "data-agent-id",
    "data-slot",
    "data-ui-sdk-part",
  ])("rejects attribute %s", (name) => {
    expect(() => validateAttrs({ [name]: "value" }, "div")).toThrow()
  })
  it("restricts roles and prevents guest buttons from submitting forms", () => {
    expect(validateAttrs({}, "button")).toEqual({ type: "button" })
    expect(() => validateAttrs({ type: "submit" }, "button")).toThrow()
    expect(() => validateAttrs({ type: "button" }, "span")).toThrow()
    expect(() => validateAttrs({ role: "unknown" }, "span")).toThrow()
  })
  it("retains empty presence attributes and serializes custom properties", () => {
    const attrs = validateAttrs(
      {
        role: "radio",
        "data-filled": "",
        "aria-checked": true,
        style: { "--volume": "50%", "--count": 3 },
      },
      "button"
    )
    expect(attrs).toMatchObject({
      role: "radio",
      type: "button",
      "data-filled": "",
      "aria-checked": "true",
    })
    expect(attrs.style).toMatch(/--volume:\s*50%/)
    expect(attrs.style).toMatch(/--count:\s*3/)
  })
  it("omits undefined attributes and undefined CSS custom properties", () => {
    expect(
      validateAttrs(
        {
          "data-filled": undefined,
          style: { "--volume": undefined },
        },
        "div"
      )
    ).toEqual({})
    expect(
      validateAttrs(
        {
          "data-filled": "",
          style: { "--volume": "50%", "--unused": undefined },
        },
        "div"
      )
    ).toEqual({
      "data-filled": "",
      style: "--volume:50%",
    })
  })
  it.each([
    { color: "red" },
    { "--x": "url(example)" },
    { "--x": "red; color: red" },
    { "--x": "image-set('example' 1x)" },
    { "--X": 1 },
    { "--x": {} },
    "color:red",
    null,
  ])("rejects unsafe style declarations", (style) => {
    expect(() => validateAttrs({ style }, "div")).toThrow()
  })
})
