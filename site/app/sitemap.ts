import type { MetadataRoute } from "next"
import { comparisons } from "./compare/registry"

function sitemap(): MetadataRoute.Sitemap {
  return [
    "/",
    "/docs/",
    "/workbench/",
    "/story/",
    "/subset/",
    "/compare/",
    ...comparisons.map(({ slug }) => `/compare/${slug}/`),
  ].map((path) => ({ url: `https://ts0.dev${path}` }))
}

export const dynamic = "force-static"
export default sitemap
