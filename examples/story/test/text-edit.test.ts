import { describe, expect, it } from "vitest"
import { replaceText } from "../src/text-edit"

// The opening tag at the first occurrence of `tag`, as sourceOf reports it.
function edit(source: string, tag: string, before: string, after: string) {
  const lines = source.slice(0, source.indexOf(tag)).split("\n")
  return {
    revision: 0,
    line: lines.length,
    column: lines.at(-1)!.length + 1,
    before,
    after,
  }
}

describe("replaceText", () => {
  it("edits the element's own text, not an attribute with the same value", () => {
    const source =
      'export const View = () => <em className="italic">italic</em>'
    expect(
      replaceText(
        { source, moduleSources: {} },
        edit(source, "<em", "italic", "underline")
      )?.source
    ).toBe('export const View = () => <em className="italic">underline</em>')
  })

  it("refuses computed text and text a component receives as a prop", () => {
    const source = [
      "function Stat({ label }) { return <dt>{label}</dt> }",
      'export const View = () => <div><p>{"Ho" + "t"}</p><Stat label="Hot" /></div>',
    ].join("\n")
    for (const tag of ["<p", "<dt"]) {
      expect(
        replaceText(
          { source, moduleSources: {} },
          edit(source, tag, "Hot", "Warm")
        )
      ).toBe(undefined)
    }
  })
})
