import { defineCatalog, prop } from "@ts0/react"
import { createElement } from "react"

const thresholdCatalog = defineCatalog({
  components: {
    Panel: { children: true },
    Threshold: { props: { value: prop.number() } },
    Button: {
      props: {
        label: prop.string(),
        onPress: prop.action(),
      },
    },
  },
})

const thresholdComponents = {
  Threshold: ({ value }: { value: number }) =>
    createElement("output", null, value),
  Button: ({ label, onPress }: { label: string; onPress?: () => void }) =>
    createElement("button", { type: "button", onClick: onPress }, label),
}

export { thresholdCatalog, thresholdComponents }
