import { createDomPreviewAdapter, createSnapdomCapture } from "@ts0/ai/preview"
import type { CaptureFn } from "@ts0/ai/preview"
import { components } from "./catalog"
import { guestFonts } from "./guest-fonts"

let snapdomCapture: Promise<CaptureFn> | undefined

// SnapDOM loads with the first capture.
const capture: CaptureFn = async (element, options) => {
  snapdomCapture ??= import("@zumer/snapdom").then(({ snapdom }) =>
    createSnapdomCapture(snapdom)
  )
  return (await snapdomCapture)(element, options)
}

// A preview frame gets the page's stylesheets, every curated font and the
// class that scopes guest CSS, so a draft looks as it does in the report.
function setupDocument(doc: Document) {
  for (const sheet of document.head.querySelectorAll(
    'style, link[rel="stylesheet"]:not([data-story-font])'
  )) {
    doc.head.append(doc.importNode(sheet, true))
  }
  for (const { href } of Object.values(guestFonts)) {
    if (href !== undefined) {
      const link = doc.createElement("link")
      link.rel = "stylesheet"
      link.href = href
      doc.head.append(link)
    }
  }
  doc.body.classList.add("story-preview")
}

// Mounts view script drafts in off-screen frames of this page.
const scriptPreview = createDomPreviewAdapter({
  components,
  capture,
  setupDocument,
})

export { scriptPreview }
