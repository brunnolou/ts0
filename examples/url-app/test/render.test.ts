// @vitest-environment jsdom

import { flushSync } from "react-dom"
import { expect, test, vi } from "vitest"
import { mountProgram } from "../src/render"

function page(source: string, data?: string) {
  const container = document.createElement("div")
  const onError = vi.fn()
  const unmount = flushSync(() =>
    mountProgram(container, source, onError, data)
  )
  return { container, onError, unmount }
}

test("renders guest components, fragments, lists and full inline styles", () => {
  const { container, unmount } = page(`
    function Item({ n }) {
      return <li key={n} style={{paddingLeft: n, "--ink": "navy", color: "var(--ink)"}}>{n}</li>
    }
    export function View() {
      return <><h1>{'<b>Notes</b>'}</h1><details open={true}><summary>List</summary>
        <ol>{[1, 2].map(n => <Item n={n} />)}{false}{null}</ol></details></>
    }`)
  expect(container.querySelector("h1")?.textContent).toBe("<b>Notes</b>")
  expect(container.querySelector("b")).toBeNull()
  expect(container.querySelector("details")?.open).toBe(true)
  expect(container.querySelector("ol")?.textContent).toBe("12")
  expect(container.querySelector("li")?.style.paddingLeft).toBe("1px")
  expect(container.querySelector("li")?.style.getPropertyValue("--ink")).toBe(
    "navy"
  )
  expect(container.querySelector("li")?.hasAttribute("key")).toBe(false)
  unmount()
})

test.each([
  ["42", "42"],
  ["false", ""],
  ["null", ""],
  ['["first", [2, false, <b>third</b>], null]', "first2third"],
])("renders primitive and array roots: %s", (source, text) => {
  const { container, unmount } = page("export const View = () => " + source)
  expect(container.textContent).toBe(text)
  unmount()
})

test.each([
  ["<embed />", /unknown component/i],
  ['<form method="post" />', /unknown prop/i],
  ['<input type="file" />', /expected/i],
  ['<input type="password" />', /expected/i],
  ['<p href="/">text</p>', /unknown prop/i],
  ["({other: 3})", /descriptor/],
  ['<button onClick={{ type: "act" }} />', /initialState/],
])("rejects output outside the view contract: %s", (expression, message) => {
  expect(() => page(`export const View = () => ${expression}`)).toThrow(message)
})

test.each(["true", '"url(sample)"'])(
  "rejects a style value of %s with a public prop diagnostic",
  (value) => {
    expect(() =>
      page(`export const View = () => <p style={{ color: ${value} }} />`)
    ).toThrow(
      expect.objectContaining({
        code: "INVALID_PROP",
        message:
          '<p>: invalid value for prop "style": The schema rejected the value.',
      })
    )
  }
)

test("passes host text to the guest as data", () => {
  const { container, unmount } = page(
    "export const View = (message) => <pre>{message}</pre>",
    "<p>Message</p>"
  )
  expect(container.querySelector("pre")?.textContent).toBe("<p>Message</p>")
  expect(container.querySelector("p")).toBeNull()
  unmount()
})

test("reports the required entry point", () => {
  expect(() => page("export const Other = () => <p/>")).toThrow(/View/)
})

test("bounds repeated guest values when materializing DOM nodes", () => {
  const source = `export function View() {
    let children = 1
    for (const n of [1,2,3,4,5,6,7,8,9,10,11,12,13]) { children = [children, children] }
    return children
  }`
  expect(() => page(source)).toThrow(/limit/i)
})

test("native controls dispatch typed local actions and retain the input across updates", () => {
  const { container, onError, unmount } = page(`
    export const initialState = () => ({text: "", saved: ""})
    export function reducer(state, action) {
      if (action.type === "edit") { return {...state, text: action.value} }
      if (action.type === "save") { return {...state, saved: state.text} }
      return {text: "", saved: ""}
    }
    export function View(data, state) {
      return <form onSubmit={{type: "save"}}>
        <label>Name <input value={state.text} onChange={{type: "edit"}} /></label>
        <button type="submit">Save</button>
        <button onClick={{type: "clear"}}>Clear</button>
        <p>{state.saved}</p>
      </form>
    }`)
  const input = container.querySelector("input")!
  // Simulate native editing before React receives the input event.
  const setter = Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    "value"
  )!.set!
  flushSync(() => {
    setter.call(input, "Ada")
    input.dispatchEvent(new Event("input", { bubbles: true }))
  })
  expect(container.querySelector("input")).toBe(input)
  const submit = new Event("submit", { bubbles: true, cancelable: true })
  flushSync(() => container.querySelector("form")!.dispatchEvent(submit))
  expect(submit.defaultPrevented).toBe(true)
  expect(container.querySelector("p")?.textContent).toBe("Ada")
  flushSync(() => container.querySelectorAll("button")[1]!.click())
  expect(input.value).toBe("")
  expect(onError).not.toHaveBeenCalled()
  unmount()
})
