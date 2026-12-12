/** @type {import("next").NextConfig} */
const config = {
  // Workspace packages ship TypeScript sources that Next compiles.
  transpilePackages: ["@ts0/core", "@ts0/react", "@ts0/ui-sdk", "@ts0/ai"],
  // Workspace packages use ESM .js specifiers in their TypeScript sources.
  experimental: { extensionAlias: { ".js": [".js", ".ts", ".tsx"] } },
  webpack(webpackConfig) {
    // Raw imports are assets, including in dev where Fast Refresh uses a
    // separate loader rule outside Next's source-transforming oneOf.
    function excludeRawLoaders(rules) {
      for (const rule of rules) {
        if (!rule || typeof rule !== "object") {
          continue
        }
        if (rule.loader || rule.use) {
          rule.resourceQuery = {
            and: [
              ...(rule.resourceQuery ? [rule.resourceQuery] : []),
              { not: /raw/ },
            ],
          }
        }
        if (Array.isArray(rule.oneOf)) {
          excludeRawLoaders(rule.oneOf)
          rule.oneOf.unshift({ resourceQuery: /raw/, type: "asset/source" })
        }
        if (Array.isArray(rule.rules)) {
          excludeRawLoaders(rule.rules)
        }
      }
    }
    excludeRawLoaders(webpackConfig.module.rules)
    webpackConfig.module.rules.push({
      resourceQuery: /raw/,
      type: "asset/source",
    })
    return webpackConfig
  },
}

export default config
