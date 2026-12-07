import {
  compileTsxView,
  type CatalogConfig,
  type CompileTsxOptions,
} from "../src/index.js"

function compileStatelessView<C extends CatalogConfig>(
  source: string,
  options: CompileTsxOptions<C>
) {
  const view = compileTsxView(source, options)
  if (view.initialState !== undefined) {
    throw new Error("Expected a stateless test view.")
  }
  return view
}

export { compileStatelessView }
