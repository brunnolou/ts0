import type { MetadataRoute } from "next"

function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: "*", allow: "/" },
    sitemap: "https://ts0.dev/sitemap.xml",
  }
}

export const dynamic = "force-static"
export default robots
