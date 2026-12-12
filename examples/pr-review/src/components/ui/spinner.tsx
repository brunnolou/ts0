import { cn } from "@/lib/utils"
import { Loader } from "pixelarticons/react/Loader.js"

function Spinner({ className, ...props }: React.ComponentProps<"svg">) {
  return (
    <Loader
      shapeRendering="crispEdges"
      data-slot="spinner"
      role="status"
      aria-label="Loading"
      className={cn("size-4 animate-spin", className)}
      {...props}
    />
  )
}

export { Spinner }
