import type { Box, SlotRef } from "@ts0/dom"

declare function measure(slot: SlotRef): Box | null
declare function focus(slot: SlotRef): void
declare function scrollIntoView(slot: SlotRef): void
declare function preventDefault(): void
declare function announce(text: string): void

export { announce, focus, measure, preventDefault, scrollIntoView }
export type { Box, DomEvent, SlotRef } from "@ts0/dom"
