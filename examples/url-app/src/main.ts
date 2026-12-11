import "./host.css"
import { inject } from "@vercel/analytics"

inject()

const empty = document.querySelector<HTMLElement>("#empty")!
let frame: HTMLIFrameElement | undefined

function showPage() {
  frame?.remove()
  frame = undefined
  const hash = location.hash
  const legacyQuery =
    location.search.startsWith("?=") && location.search.length > 2
  empty.hidden = (hash.startsWith("#=") && hash !== "#=") || legacyQuery
  if (!empty.hidden) {
    return
  }
  const story = hash.startsWith("#=s1.")

  const page = document.createElement("iframe")
  frame = page
  page.id = "page"
  page.className =
    "block h-screen w-full border-0 supports-[height:100dvh]:h-dvh"
  page.title = story ? "Shared Story Studio report" : "ts0 page"
  page.setAttribute(
    "sandbox",
    story ? "allow-scripts" : "allow-scripts allow-forms"
  )
  page.addEventListener(
    "load",
    () => {
      // The sandbox has an opaque origin.
      page.contentWindow?.postMessage({ hash, legacyQuery }, "*")
    },
    { once: true }
  )
  page.src = story ? "/story.html" : "/page.html"
  empty.after(page)
}

window.addEventListener("message", (event) => {
  if (
    frame &&
    event.source === frame.contentWindow &&
    event.origin === "null" &&
    event.data === "empty"
  ) {
    frame.remove()
    frame = undefined
    empty.hidden = false
  }
})
if (location.pathname === "/$") {
  window.addEventListener("hashchange", showPage)
  showPage()
}
