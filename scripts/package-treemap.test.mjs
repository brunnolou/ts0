import assert from "node:assert/strict"
import test from "node:test"
import { packageTreemap } from "../site/app/package-treemap.ts"

test("packs every package on the base in proportion to its measured bytes", () => {
  const packages = [1024, 1024, 32768, 128, 4096, 1, 200].map((gzBytes, i) => ({
    name: `package-${i}`,
    gzBytes,
  }))
  const { width, depth, tiles } = packageTreemap(packages)
  assert.equal(tiles.length, packages.length)
  assert.deepEqual(tiles, packageTreemap(packages.toReversed()).tiles)
  const volumePerByte = ({ width, depth, height, gzBytes }) =>
    (width * depth * height) / gzBytes
  for (const [i, tile] of tiles.entries()) {
    assert.ok(
      Math.abs(volumePerByte(tile) / volumePerByte(tiles[0]) - 1) < 1e-10
    )
    assert.ok(tile.x >= 0 && tile.x + tile.width <= width)
    assert.ok(tile.y >= 0 && tile.y + tile.depth <= depth)
    for (const later of tiles.slice(i + 1)) {
      // Disjoint footprints, with the back tile drawn first on the split axis.
      assert.ok(
        tile.x + tile.width <= later.x || tile.y + tile.depth <= later.y
      )
    }
  }
})

test("resizes the base and blocks when a bundle changes", () => {
  const measure = (gzBytes) => packageTreemap([{ name: "test", gzBytes }])
  const before = measure(1000)
  const after = measure(8000)
  assert.equal(after.width, 2 * before.width)
  assert.equal(after.depth, 2 * before.depth)
  assert.equal(after.tiles[0].height, 2 * before.tiles[0].height)
  assert.throws(() => measure(0), /Invalid bundle size/)
})
