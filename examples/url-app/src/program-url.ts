import { decodeGzipLink, encodeGzipLink, linkBytes } from "../../gzip-link.ts"

const maxSourceBytes = 64 * 1024
const programLink = {
  prefix: "#=g.",
  name: "program",
  maxBytes: maxSourceBytes,
  sizeError: "The program exceeds the 64 KiB source limit.",
}

function makeProgramFragment(source: string) {
  return encodeGzipLink(source, programLink)
}

async function readProgramFragment(
  hash: string,
  legacyQuery = false
): Promise<string | null> {
  if (!hash.startsWith("#=") || hash === "#=") {
    if (legacyQuery) {
      throw new Error("Change ?= to #= in the address to run this program.")
    }
    return null
  }
  if (hash.startsWith(programLink.prefix)) {
    return decodeGzipLink(hash, programLink)
  }
  if (hash.length > 2 + maxSourceBytes * 3) {
    throw new Error(programLink.sizeError)
  }
  let source: string
  try {
    source = decodeURIComponent(hash.slice(2))
  } catch {
    throw new Error("The link contains invalid percent-encoded UTF-8 source.")
  }
  linkBytes(source, programLink)
  return source
}

export { makeProgramFragment, maxSourceBytes, readProgramFragment }
