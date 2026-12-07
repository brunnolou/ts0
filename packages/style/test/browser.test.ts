// @vitest-environment jsdom

import { expect, test } from "vitest"
import { styleAttribute } from "../src/index.js"

test("applies serialized CSS through a vanilla DOM style attribute", () => {
  const el = document.createElement("div")
  el.setAttribute(
    "style",
    styleAttribute({
      backgroundColor: "tomato",
      width: 24,
      opacity: 0.7,
      "--accent": "coral",
    })!
  )
  expect(el.style.backgroundColor).toBe("tomato")
  expect(el.style.width).toBe("24px")
  expect(el.style.opacity).toBe("0.7")
  expect(el.style.getPropertyValue("--accent")).toBe("coral")
})
