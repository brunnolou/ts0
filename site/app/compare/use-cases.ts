const useCaseCatalog = {
  "malleable-dashboards": {
    title: "Malleable dashboards",
    example: { label: "Workbench", href: "/workbench/" },
  },
  "generative-ui": {
    title: "Generative UI",
    example: { label: "Story Studio", href: "/story/" },
  },
  "mini-apps": {
    title: "Prompt-built mini apps",
    example: { label: "ts0.app", href: "https://ts0.app/" },
  },
  rules: { title: "User-defined rules and formulas", example: null },
  "durable-workflows": { title: "Durable agent workflows", example: null },
  "backend-plugins": { title: "Custom backend plugins", example: null },
} as const

type UseCaseId = keyof typeof useCaseCatalog

export { useCaseCatalog }
export type { UseCaseId }
