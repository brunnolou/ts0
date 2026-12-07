import { createRoot } from "react-dom/client"
import { Workbench } from "./workbench"

const container = document.getElementById("root")
if (!container) {
  throw new Error("Workbench root is missing.")
}
createRoot(container).render(<Workbench />)
