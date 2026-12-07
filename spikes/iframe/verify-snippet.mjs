import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { renderToString } from "react-dom/server"
import { registerTs0Modules } from "./register-ts0-modules.mjs"
import { makeData } from "./workload.mjs"

const app = "./review-app.tsx"
const host = "./ts0-host.tsx"
const displayed = readFileSync(0, "utf8")
const read = (file) => readFileSync(new URL(file, import.meta.url), "utf8")
const mode = process.argv[2]
assert.ok(mode === "host" || mode === "guest" || mode === "app")
if (mode !== "guest") {
  assert.equal(displayed, read(mode === "host" ? host : app).trim())
}
registerTs0Modules({
  [host]: mode === "host" ? displayed : read(host),
  ...(mode === "app" ? { [app]: displayed } : {}),
})

const { createWidget } = await import(host)
const { renderTree } = await import("@ts0/react")
const source = mode === "guest" ? displayed : read("./view.tsx")
const [data] = makeData(1)
const commands = []
const record = (command) =>
  commands.push({ ...command, payload: { ...command.payload } })
const Widget = createWidget(source, record)
const widget = Widget({ data })
const html = renderToString(widget)
assert.ok(html.includes(`<h2>${data.title}</h2>`))
assert.ok(html.includes(`<p class="value">${data.value}</p>`))
assert.deepEqual(
  [...html.matchAll(/<li[^>]*>([^<]*)<\/li>/g)].map((match) => match[1]),
  data.rows
)
assert.ok(
  html.includes('<button type="button" class="approve">Approve</button>')
)

function clickApprove(widget) {
  const { view, data, components, onCommand } = widget.props
  assert.equal(view.reducer, undefined)
  const rendered = renderTree(view.render(data), components, { onCommand })
  const approve = rendered.props.children.at(-1)
  const button = approve.type(approve.props)
  button.props.onClick()
}

clickApprove(widget)
assert.deepEqual(commands, [{ type: "approve", payload: { id: data.id } }])
commands.length = 0
const wrongReview = source.replace("id: data.id", 'id: "other-review"')
assert.notEqual(wrongReview, source)
const WrongWidget = createWidget(wrongReview, record)
clickApprove(WrongWidget({ data }))
assert.deepEqual(commands, [])

if (mode === "app") {
  const { ApprovalCard } = await import(app)
  const approvedIds = []
  const request = { id: "request-7", title: "Refund order 7" }
  const card = ApprovalCard({
    request,
    onApprove: (id) => approvedIds.push(id),
  })
  assert.equal(
    renderToString(card),
    '<article><h2>Refund order 7</h2><button type="button">Approve</button></article>'
  )
  clickApprove(card)
  assert.deepEqual(approvedIds, [request.id])
}
