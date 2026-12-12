"use client"

import { RotateCcwIcon } from "lucide-react"
import { useRef } from "react"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"

function ResetViewDialog({ onReset }: { readonly onReset: () => void }) {
  const confirmed = useRef(false)

  return (
    <Dialog
      onOpenChange={(open) => {
        if (open) {
          confirmed.current = false
        }
      }}
    >
      <DialogTrigger
        render={
          <Button
            size="xs"
            variant="ghost"
            className="ml-auto rounded-full text-muted-foreground"
            title="Default PR view and a new conversation"
          />
        }
      >
        <RotateCcwIcon />
        Reset
      </DialogTrigger>
      <DialogContent initialFocus="[data-reset-cancel]" showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>Reset view and conversation?</DialogTitle>
          <DialogDescription>
            This restores the default PR view and clears your conversation. The
            cleared conversation cannot be restored. Other view drafts and saved
            views are kept.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <DialogClose
            render={<Button data-reset-cancel="" variant="outline" />}
          >
            Cancel
          </DialogClose>
          <DialogClose
            render={<Button variant="destructive" />}
            onClick={() => {
              if (!confirmed.current) {
                confirmed.current = true
                onReset()
              }
            }}
          >
            Reset view and conversation
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export { ResetViewDialog }
