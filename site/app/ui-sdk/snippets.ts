const catalogHost = `import { compileUiSdkView, createUiSdkCatalog } from "@ts0/ui-sdk"
import { Ts0View } from "@ts0/react"
import { Tabs, Button } from "./ui"

const ui = createUiSdkCatalog({ components: { Tabs, Button } })
const compiled = compileUiSdkView(source, { ui })
const preview = <Ts0View {...compiled} />`

const catalogGuest = `export const View = () => (
  <Tabs defaultValue="preview">
    <TabsList aria-label="View"><TabsTab value="preview">Preview</TabsTab></TabsList>
    <TabsPanel value="preview"><Button>Run</Button></TabsPanel>
  </Tabs>
)`

const primitiveGuest = `import { createParts, definePrimitive } from "@ts0/ui-sdk/guest"

export const rating = () => definePrimitive({
  name: "rating",
  state: () => ({ value: 1 }),
  api: ({ store }) => ({ rate: value => store.set({ value }) }),
  slots: slot => ({
    root: slot({ attrs: state => ({ "aria-label": "Rating: " + state.value }) }),
    star: slot({ press: ({ api }) => api.rate(2) }),
  }),
})

export function View() {
  const Rating = createParts(rating, { root: "div", star: "button" })
  return <Rating.Root><Rating.Star>Rate 2</Rating.Star></Rating.Root>
}`

const primitiveHost = `const compiled = compileUiSdkView(source, { ui, limits })
const preview = <Ts0View {...compiled} />`

const demoHost = `import { compileUiSdkView, createUiSdkCatalog } from "@ts0/ui-sdk"
import { Ts0View } from "@ts0/react"
import { createAgent } from "@ui-sdk/react/agent"

const agent = createAgent()
const ui = createUiSdkCatalog({
  allow: ["Tabs", "TabsList", "TabsTab", "TabsPanel", "Button"],
})
const limits = { maxFuel: 100_000, maxMemory: 65_536 }
const compiled = compileUiSdkView(source, { ui, limits })
const preview = <Ts0View {...compiled} />`

const strictTest = `// vitest.setup.ts
declare global {
  var __UI_SDK_STRICT__: boolean | undefined
}
globalThis.__UI_SDK_STRICT__ = true

export {}`

const parity = `$ pnpm check:ui-sdk-parity
54 families · 360 catalog parts · 6 excluded parts`

export {
  catalogGuest,
  catalogHost,
  demoHost,
  parity,
  primitiveGuest,
  primitiveHost,
  strictTest,
}
