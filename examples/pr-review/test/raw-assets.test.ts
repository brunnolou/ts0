import { describe, expect, it } from "vitest"
// Next config is consumed directly by Node and has no declaration file.
// @ts-expect-error JavaScript configuration module
import config from "../next.config.mjs"

describe("raw asset boundary", () => {
  it("excludes raw imports from independent and nested loaders", () => {
    const refresh = { use: ["react-refresh-loader"] }
    const source = { use: ["swc-loader"], resourceQuery: /existing/ }
    const normal = { type: "asset/resource" }
    const nested = { oneOf: [source, normal] }
    const webpack = { module: { rules: [refresh, nested] } }
    config.webpack(webpack)
    expect(refresh).toMatchObject({
      resourceQuery: { and: [{ not: /raw/ }] },
    })
    expect(source.resourceQuery).toEqual({
      and: [/existing/, { not: /raw/ }],
    })
    expect(nested.oneOf[0]).toEqual({
      resourceQuery: /raw/,
      type: "asset/source",
    })
    expect(normal).toEqual({ type: "asset/resource" })
    expect(refresh.use).toEqual(["react-refresh-loader"])
  })
})
