import {
  compileTsxView,
  defineCatalog,
  prop,
  Ts0View,
  type CatalogRegistry,
} from "@ts0/react"

// 1. The components the model may use. Approve sends an "approve" command.
const catalog = defineCatalog({
  components: {
    Card: { children: true },
    Title: { children: true },
    Approve: { children: true, props: { onPress: prop.command(["approve"]) } },
  },
  commands: { approve: { payload: { id: prop.string() } } },
})

// 2. Your React components for them
const components = {
  Card: "article",
  Title: "h2",
  Approve: ({ children, onPress }) => (
    <button type="button" onClick={() => onPress()}>
      {children}
    </button>
  ),
} satisfies CatalogRegistry<typeof catalog>

// 3. The card the model wrote
const generated = `
export const View = (request: { id: string; title: string }) => (
  <Card>
    <Title>{request.title}</Title>
    <Approve onPress={{ type: "approve", payload: { id: request.id } }}>
      Approve
    </Approve>
  </Card>
)
`

// 4. Compile once. Render it in your page and handle Approve like any click.
const view = compileTsxView(generated, { catalog })

type Request = { id: string; title: string }

function ApprovalCard({
  request,
  onApprove,
}: {
  request: Request
  onApprove: (id: string) => void
}) {
  return (
    <Ts0View
      view={view}
      data={request}
      components={components}
      onCommand={({ payload }) => {
        // Approve only the request this card shows
        if (payload.id === request.id) {
          onApprove(request.id)
        }
      }}
    />
  )
}

export { ApprovalCard }
