import { createElement } from "react"
import { flushSync } from "react-dom"
import { createRoot } from "react-dom/client"
import { compile, Ts0Error } from "@ts0/core"
import { compileTsxView, defineCatalog, prop, renderTree } from "@ts0/react"
import { runAsyncCorpus, runCorpus } from "./corpus.mjs"

const value = compile(
  "export const add = (a: number, b: number) => a + b"
).call("add", [20, 22])
const catalog = defineCatalog({
  components: { Label: { props: { text: prop.string() } } },
})
const view = compileTsxView(
  "export const View = (data: { name: string }) => <Label text={data.name} />",
  { catalog }
)
const tree = view.render({ name: "ts0 under CSP" })
const element = renderTree(tree, {
  Label: ({ text }) => createElement("strong", null, text),
})
const root = createRoot(document.getElementById("root"))
flushSync(() => root.render(element))

window.ts0Verification = (async () => {
  const { compileAsync } = await import("@ts0/core/async")
  const tasks = await runAsyncCorpus(
    compileAsync,
    Ts0Error,
    () => import("@ts0/core/durable")
  )
  return {
    value,
    tree,
    tasks,
    ...runCorpus(compile),
  }
})()
