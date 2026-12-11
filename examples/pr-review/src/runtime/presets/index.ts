import defaultSource from "./default.ts0.tsx?raw"
import productDesignSource from "./product-design.ts0.tsx?raw"
import securityAuditSource from "./security-audit.ts0.tsx?raw"

type PresetId = "default" | "product-design" | "security-audit"

type Preset = {
  readonly id: PresetId
  readonly label: string
  readonly description: string
  /** Guest TSX the host compiles with `compilePrView`. */
  readonly source: string
}

const DEFAULT_PRESET_ID: PresetId = "default"

/** The built-in views, each a full GitHub Dark pull request page. */
const PRESETS: readonly Preset[] = [
  {
    id: "default",
    label: "Classic GitHub view",
    description:
      "The full pull request page with Conversation, Commits, Checks and Files changed, every file in path order.",
    source: defaultSource,
  },
  {
    id: "product-design",
    label: "Product & design brief",
    description:
      "An AI brief of user-facing changes and copy first, with tests, backend and noise folded away.",
    source: productDesignSource,
  },
  {
    id: "security-audit",
    label: "Logic & schema audit",
    description:
      "Billing logic and the SQL migration up front with an AI risk summary and a security checklist.",
    source: securityAuditSource,
  },
]

function getPresetById(id: PresetId): Preset {
  return PRESETS.find((preset) => preset.id === id) ?? PRESETS[0]!
}

export { DEFAULT_PRESET_ID, getPresetById, PRESETS }
export type { Preset, PresetId }
