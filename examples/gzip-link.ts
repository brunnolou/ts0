type GzipLink = {
  prefix: string
  name: string
  maxBytes: number
  sizeError: string
}

const storyFragmentPrefix = "#=s1."

function linkBytes(text: string, { name, maxBytes, sizeError }: GzipLink) {
  if (!text.length) {
    throw new Error(`The ${name} is empty.`)
  }
  if (text.length > maxBytes) {
    throw new Error(sizeError)
  }
  const bytes = new TextEncoder().encode(text)
  if (bytes.length > maxBytes) {
    throw new Error(sizeError)
  }
  return bytes
}

async function encodeGzipLink(text: string, link: GzipLink) {
  const compressed = new Blob([linkBytes(text, link)])
    .stream()
    .pipeThrough(new CompressionStream("gzip"))
  const bytes = new Uint8Array(await new Response(compressed).arrayBuffer())
  let binary = ""
  for (const byte of bytes) {
    binary += String.fromCharCode(byte)
  }
  return (
    link.prefix +
    btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "")
  )
}

async function decodeGzipLink(fragment: string, link: GzipLink) {
  const { prefix, name, maxBytes, sizeError } = link
  if (!fragment.startsWith(prefix)) {
    throw new Error(`The link does not contain a ${name}.`)
  }
  // Gzip framing and deflate blocks can make incompressible text slightly larger.
  if (
    fragment.length >
    prefix.length + Math.ceil(((maxBytes + 1024) * 4) / 3)
  ) {
    throw new Error(`The compressed ${name} is too large.`)
  }
  const payload = fragment.slice(prefix.length)
  if (!/^[A-Za-z0-9_-]+$/.test(payload) || payload.length % 4 === 1) {
    throw new Error(`The link contains an invalid base64url ${name}.`)
  }
  const binary = atob(payload.replaceAll("-", "+").replaceAll("_", "/"))
  const compressed = Uint8Array.from(binary, (char) => char.charCodeAt(0))
  // Feeding all compressed input in one write can inflate it before our first read.
  let offset = 0
  const input = new ReadableStream<Uint8Array<ArrayBuffer>>({
    pull(controller) {
      const chunk = compressed.subarray(offset, offset + 256)
      controller.enqueue(chunk)
      offset += chunk.length
      if (offset === compressed.length) {
        controller.close()
      }
    },
  })
  const reader = input.pipeThrough(new DecompressionStream("gzip")).getReader()
  const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true })
  let text = ""
  let size = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) {
        text += decoder.decode()
        break
      }
      size += value.byteLength
      if (size > maxBytes) {
        await reader.cancel()
        break
      }
      text += decoder.decode(value, { stream: true })
    }
  } catch {
    throw new Error(
      `The link must contain valid gzip-compressed UTF-8 ${name} text.`
    )
  } finally {
    reader.releaseLock()
  }
  if (size > maxBytes) {
    throw new Error(sizeError)
  }
  if (!text.length) {
    throw new Error(`The ${name} is empty.`)
  }
  return text
}

export { decodeGzipLink, encodeGzipLink, linkBytes, storyFragmentPrefix }
