type BundleSize = { name: string; gzBytes: number }

function formatBundleSize(bytes: number) {
  return `${(bytes / 1_000).toFixed(1)} kB`
}
type Tile = BundleSize & {
  x: number
  y: number
  width: number
  depth: number
  height: number
}

function packageTreemap(packages: readonly BundleSize[]) {
  // Scale all three axes by the cube root so volume is proportional to bytes.
  const cells = packages
    .map(({ name, gzBytes }) => {
      if (!Number.isSafeInteger(gzBytes) || gzBytes <= 0) {
        throw new Error(`Invalid bundle size for ${name}`)
      }
      const side = 4 * Math.cbrt(gzBytes)
      return { name, gzBytes, area: side * side, height: side * 0.4 }
    })
    .sort((a, b) => b.gzBytes - a.gzBytes || a.name.localeCompare(b.name))
  const area = cells.reduce((sum, cell) => sum + cell.area, 0)
  const width = Math.sqrt(area * 1.2)
  const depth = width / 1.2
  const tiles: Tile[] = []

  // Bisect the longer edge near half the area. Emit the back half first
  // so every later prism can only occlude one behind it.
  function pack(
    start: number,
    end: number,
    x: number,
    y: number,
    w: number,
    d: number,
    area: number
  ) {
    if (end - start === 1) {
      const { name, gzBytes, height } = cells[start]
      // The same fractional inset on every roof preserves volume ratios.
      tiles.push({
        name,
        gzBytes,
        x: x + w * 0.025,
        y: y + d * 0.025,
        width: w * 0.95,
        depth: d * 0.95,
        height,
      })
      return
    }
    let mid = start + 1
    let back = cells[start].area
    while (mid < end - 1 && back + cells[mid].area / 2 < area / 2) {
      back += cells[mid++].area
    }
    const share = back / area
    if (w >= d) {
      const cut = w * share
      pack(start, mid, x, y, cut, d, back)
      pack(mid, end, x + cut, y, w - cut, d, area - back)
    } else {
      const cut = d * share
      pack(start, mid, x, y, w, cut, back)
      pack(mid, end, x, y + cut, w, d - cut, area - back)
    }
  }
  if (cells.length > 0) {
    pack(0, cells.length, 0, 0, width, depth, area)
  }
  return { width, depth, tiles }
}

export { formatBundleSize, packageTreemap }
export type { BundleSize }
