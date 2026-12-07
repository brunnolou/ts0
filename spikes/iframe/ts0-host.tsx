import {
  compileTsxView,
  defineCatalog,
  prop,
  Ts0View,
  type CatalogCommand,
} from "@ts0/react"
import { components } from "./components.mjs"

const catalog = defineCatalog({
  components: {
    Card: { children: true },
    Title: { children: true },
    Value: { children: true },
    Rows: { children: true },
    Row: { children: true },
    Approve: { children: true, props: { onPress: prop.command(["approve"]) } },
  },
  commands: { approve: { payload: { id: prop.string() } } },
})

type ReviewData = { id: string; title: string; value: string; rows: string[] }

function createWidget(
  source: string,
  onApprove?: (command: CatalogCommand<typeof catalog>) => void
) {
  const view = compileTsxView(source, { catalog })
  return function Widget({ data }: { data: ReviewData }) {
    return (
      <Ts0View
        view={view}
        data={data}
        components={components}
        onCommand={(command) => {
          if (command.type === "approve" && command.payload.id === data.id) {
            onApprove?.(command)
          }
        }}
      />
    )
  }
}

export { createWidget }
