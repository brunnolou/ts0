import { openAsBlob } from "node:fs"
import { makeProgramFragment, maxSourceBytes } from "../src/program-url.ts"

try {
  const [file, ...extra] = process.argv.slice(2)
  if (!file || extra.length) {
    throw new Error("Usage: node examples/url-app/scripts/link.mjs page.tsx")
  }
  const blob = await openAsBlob(file)
  if (blob.size > maxSourceBytes) {
    throw new Error("The program exceeds the 64 KiB source limit.")
  }
  const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true })
  const source = decoder.decode(await blob.arrayBuffer())
  console.log("https://ts0.app/$" + (await makeProgramFragment(source)))
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
