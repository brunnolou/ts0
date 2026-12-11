import { describe, expect, it } from "vitest"
import {
  makeProgramFragment,
  maxSourceBytes,
  readProgramFragment,
} from "../src/program-url"

const link = (suffix: string) => new URL("https://ts0.app/$" + suffix)

function readProgramUrl(url: URL) {
  return readProgramFragment(
    url.hash,
    url.search.startsWith("?=") && url.search.length > 2
  )
}

async function compressedLink(bytes: Uint8Array<ArrayBuffer>) {
  const stream = new Blob([bytes])
    .stream()
    .pipeThrough(new CompressionStream("gzip"))
  const compressed = new Uint8Array(await new Response(stream).arrayBuffer())
  return link(
    "#=g." +
      btoa(Array.from(compressed, (byte) => String.fromCharCode(byte)).join(""))
        .replaceAll("+", "-")
        .replaceAll("/", "_")
        .replace(/=+$/, "")
  )
}

describe("program links", () => {
  it("returns null when the fragment has no program", async () => {
    expect(await readProgramUrl(link(""))).toBeNull()
    expect(await readProgramUrl(link("#="))).toBeNull()
    expect(await readProgramUrl(link("?="))).toBeNull()
    expect(await readProgramUrl(link("?ref=demo#main"))).toBeNull()
  })

  it("decodes raw fragment source exactly once and preserves literal plus signs", async () => {
    const source =
      'export function View() { return <p>{"Olá + &amp; # %20 🐡"}</p> }'
    const encoded = encodeURIComponent(source).replace("%2B", "+")
    expect(await readProgramUrl(link("#=" + encoded))).toBe(source)
  })

  it("only reads the fragment when a URL also has a query", async () => {
    const source = "export const View = () => <p>Hello</p>"
    const plain = "#=" + encodeURIComponent(source)
    const gzip = await makeProgramFragment(source)
    expect(await readProgramUrl(link("?ref=demo" + plain))).toBe(source)
    expect(await readProgramUrl(link("?=%ff" + gzip))).toBe(source)
  })

  it("gives a fragment hint for query-only program links", async () => {
    for (const suffix of ["", "#main", "#="]) {
      await expect(readProgramUrl(link("?=%ff" + suffix))).rejects.toThrow(
        "Change ?= to #="
      )
    }
  })

  it("round trips a full-size Unicode program through the compact format", async () => {
    const source = "🐡".repeat(maxSourceBytes / 4)
    const fragment = await makeProgramFragment(source)
    expect(fragment).toMatch(/^#=g\.[\w-]+$/)
    expect(await readProgramUrl(link(fragment))).toBe(source)
  })

  it.each(["#=%ff", "#=g.", "#=g.A", "#=g.%", "#=g.aGVsbG8"])(
    "rejects a malformed program (%s)",
    async (suffix) => {
      await expect(readProgramUrl(link(suffix))).rejects.toThrow()
    }
  )

  it("rejects oversized inputs in both encodings and on the write path", async () => {
    const source = "é".repeat(maxSourceBytes / 2 + 1)
    await expect(makeProgramFragment(source)).rejects.toThrow(/64 KiB/)
    await expect(
      readProgramUrl(link("#=" + encodeURIComponent(source)))
    ).rejects.toThrow(/64 KiB/)
    await expect(
      readProgramUrl(link("#=" + source.replaceAll("é", "%41%41")))
    ).rejects.toThrow(/64 KiB/)
    await expect(
      readProgramUrl(link("#=g." + "A".repeat(maxSourceBytes * 2)))
    ).rejects.toThrow(/too large/)
  })

  it("checks actual output size during gzip inflation", async () => {
    const compressed = await compressedLink(new Uint8Array(maxSourceBytes * 16))
    await expect(readProgramUrl(compressed)).rejects.toThrow(/64 KiB/)
  })

  it("rejects invalid UTF-8 and empty gzip contents", async () => {
    await expect(
      readProgramUrl(await compressedLink(Uint8Array.of(255)))
    ).rejects.toThrow(/UTF-8/)
    await expect(
      readProgramUrl(await compressedLink(new Uint8Array()))
    ).rejects.toThrow(/empty/)
  })
})
