import { openSharedStory } from "@ts0/example-story/viewer"
import { receiveProgram } from "./frame-message"

const container = document.querySelector<HTMLElement>("#program")!

receiveProgram((hash) => void openSharedStory(container, hash))
