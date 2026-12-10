import { crc32, deflateSync } from "node:zlib"

function chunk(type: string, data: Uint8Array) {
  const head = Buffer.alloc(8)
  head.writeUInt32BE(data.length, 0)
  head.write(type, 4, "latin1")
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])), 0)
  return Buffer.concat([head, data, crc])
}

/** A real grayscale PNG, padded with a tEXt chunk of `padding` bytes. */
function png(width: number, height: number, padding = 0) {
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width, 0)
  header.writeUInt32BE(height, 4)
  header[8] = 8
  const rows = Buffer.alloc((width + 1) * height)
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(rows)),
    ...(padding > 0
      ? [chunk("tEXt", Buffer.from(`Comment\0${"x".repeat(padding)}`))]
      : []),
    chunk("IEND", new Uint8Array()),
  ]).toString("base64")
}

// Encoded by ffmpeg and checked with macOS sips.
const jpeg4x3 =
  "/9j/4AAQSkZJRgABAgAAAQABAAD//gAQTGF2YzYyLjExLjEwMAD/2wBDAAgUFBcUFxsbGxsbGyAeICEhISAgICAhISEkJCQqKiokJCQhISQkKCgqKi4vLisrKisvLzIyMjw8OTlGRkhWVmf/xABMAAEBAAAAAAAAAAAAAAAAAAAABgEBAQAAAAAAAAAAAAAAAAAABgcQAQAAAAAAAAAAAAAAAAAAAAARAQAAAAAAAAAAAAAAAAAAAAD/wAARCAADAAQDASIAAhEAAxEA/9oADAMBAAIRAxEAPwCLAE1/f//Z"
// A lossy VP8 key frame.
const webp4x3 =
  "UklGRkQAAABXRUJQVlA4IDgAAACwAgCdASoEAAMAAEcIhYWIhYSIAgICdaoD+AIM/SgA/v9NEv/8WFfxYV/FhX/xYV/8/M7txfzmAA=="
const webpLossless1x1 = "UklGRhoAAABXRUJQVlA4TA0AAAAvAAAAEAcQERGIiP4HAA=="
const webpExtended1x1 =
  "UklGRiwAAABXRUJQVlA4WAoAAAAAAAAAAAAAAAAAVlA4TA0AAAAvAAAAEAcQERGIiP4HAA=="

/** Drops the last `bytes` decoded bytes and re-encodes the rest. */
function truncated(data: string, bytes: number) {
  const raw = Buffer.from(data, "base64")
  return raw.subarray(0, raw.length - bytes).toString("base64")
}

export { jpeg4x3, png, truncated, webp4x3, webpExtended1x1, webpLossless1x1 }
