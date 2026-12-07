import "../json-render/built-ts0.mjs"

const [{ compile, Ts0Error }, { jsxLiterals, replaceLiteral }, react] =
  await Promise.all([
    import("@ts0/core"),
    import("@ts0/core/source"),
    import("@ts0/react"),
  ])
const { actionFor, CatalogError, compileTsxView, defineCatalog, prop } = react

export {
  actionFor,
  CatalogError,
  compile,
  compileTsxView,
  defineCatalog,
  jsxLiterals,
  prop,
  replaceLiteral,
  Ts0Error,
}
