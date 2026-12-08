import type { MetadataRoute } from "next"
import { securityReview } from "./blog/post"
import { comparisons } from "./compare/registry"

function sitemap(): MetadataRoute.Sitemap {
  return [
    "/",
    "/docs/",
    "/ui-sdk/",
    "/blog/",
    securityReview.path,
    "/workbench/",
    "/story/",
    "/subset/",
    "/compare/",
    ...comparisons.map(({ slug }) => `/compare/${slug}/`),
  ].map((path) => ({ url: `https://ts0.dev${path}` }))
}

export const dynamic = "force-static"
export default sitemap
