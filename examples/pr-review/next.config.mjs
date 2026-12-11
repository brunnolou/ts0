/** @type {import("next").NextConfig} */
const config = {
  // Workspace packages ship TypeScript sources that Next compiles.
  transpilePackages: ["@ts0/core", "@ts0/react", "@ts0/ui-sdk", "@ts0/ai"],
  // Workspace packages use ESM .js specifiers in their TypeScript sources.
  experimental: { extensionAlias: { ".js": [".js", ".ts", ".tsx"] } },
  webpack(webpackConfig) {
    // A `?raw` import is the file's text. Each `oneOf` stops at its first
    // match, so this rule keeps the SWC loader off guest `.tsx` sources.
    const raw = { resourceQuery: /raw/, type: "asset/source" }
    for (const rule of webpackConfig.module.rules) {
      if (rule && Array.isArray(rule.oneOf)) {
        rule.oneOf.unshift(raw)
      }
    }
    webpackConfig.module.rules.push(raw)
    return webpackConfig
  },
}

export default config
