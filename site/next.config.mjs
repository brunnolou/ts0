/** @type {import("next").NextConfig} */
const config = {
  output: "export",
  trailingSlash: true,
  // Workspace packages use ESM .js specifiers in their TypeScript sources.
  experimental: { extensionAlias: { ".js": [".js", ".ts", ".tsx"] } },
}

export default config
