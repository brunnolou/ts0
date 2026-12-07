import "../json-render/built-ts0.mjs"

const [
  { compile, Ts0Error },
  { jsxElements, replaceLiteral, setLiteralProp },
  react,
] = await Promise.all([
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
  jsxElements,
  prop,
  replaceLiteral,
  setLiteralProp,
  Ts0Error,
}
