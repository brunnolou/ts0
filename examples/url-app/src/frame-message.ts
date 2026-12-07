const hostOrigin = new URL(document.URL).origin

function receiveProgram(handler: (hash: string, legacyQuery: boolean) => void) {
  function receive(event: MessageEvent) {
    if (
      parent !== window &&
      event.source === parent &&
      event.origin === hostOrigin &&
      typeof event.data?.hash === "string"
    ) {
      window.removeEventListener("message", receive)
      handler(event.data.hash, event.data.legacyQuery === true)
    }
  }

  window.addEventListener("message", receive)
}

export { hostOrigin, receiveProgram }
