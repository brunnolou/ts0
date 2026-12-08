import type { ComponentType } from "react"
import type { UiSdkComponentName } from "./catalog.js"

const behaviorNames = {
  roving: "roving-focus",
  grid: "grid-focus",
  selection: "selection",
  reorder: "reorder",
} as const
const defaultBehaviors = Object.freeze(Object.values(behaviorNames))
type UiSdkBehaviorName = (typeof defaultBehaviors)[number]

type UiSdkCatalogOptions = {
  readonly allow?: readonly UiSdkComponentName[]
  readonly components?: Partial<Record<UiSdkComponentName, ComponentType<any>>>
  readonly behaviors?: readonly UiSdkBehaviorName[]
}

export { behaviorNames, defaultBehaviors }
export type { UiSdkBehaviorName, UiSdkCatalogOptions, UiSdkComponentName }
