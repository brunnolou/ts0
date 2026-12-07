import { createGuestTailwind } from "./guest-tailwind"
import { readProgramFragment } from "./program-url"
import { mountProgram } from "./render"
import statusPage from "./status-page.tsx?raw"

const container = document.querySelector<HTMLElement>("#program")!

async function showPage(hash: string, legacyQuery: boolean) {
  let unmount: (() => void) | undefined
  function showError(error: unknown) {
    queueMicrotask(() => {
      unmount?.()
      const message = error instanceof Error ? error.message : String(error)
      mountProgram(container, statusPage, () => {}, {
        title: "This page couldn’t run",
        detail: message.slice(0, 1000),
      })
    })
  }
  try {
    const source = await readProgramFragment(hash, legacyQuery)
    if (!source?.trim()) {
      parent.postMessage("empty", hostOrigin)
      return
    }
    const styles = await createGuestTailwind(document)
    unmount = mountProgram(container, source, showError, undefined, styles)
  } catch (error) {
    showError(error)
  }
}

receiveProgram((hash, legacyQuery) => void showPage(hash, legacyQuery))
import { hostOrigin, receiveProgram } from "./frame-message"
