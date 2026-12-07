import { iframe } from "./pages/iframe"
import { jsInterpreters } from "./pages/js-interpreters"
import { jsonRender } from "./pages/json-render"
import { quickjs } from "./pages/quickjs"
import { vercelRun } from "./pages/vercel-run"
import type { ComparisonPage } from "./types"

const comparisons: readonly ComparisonPage[] = [
  jsonRender,
  iframe,
  vercelRun,
  jsInterpreters,
  quickjs,
]

export { comparisons }
