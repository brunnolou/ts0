import { Button } from "@ui-sdk/react/button"
import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@ui-sdk/react/dialog"
import { Field, FieldLabel } from "@ui-sdk/react/field"
import { Input } from "@ui-sdk/react/input"
import { Share } from "pixelarticons/react/Share.js"
import { useRef, useState } from "react"
import type { StorySnapshot } from "./story"
import { makeStoryFragment } from "./story-share"

type ShareState = { link: string } | { error: string } | null

function ShareStory({ snapshot }: { snapshot: StorySnapshot }) {
  const [share, setShare] = useState<ShareState>(null)
  const [status, setStatus] = useState("")
  const generation = useRef(0)
  const input = useRef<HTMLInputElement>(null)

  function onOpenChange(open: boolean) {
    const request = ++generation.current
    if (!open) {
      return
    }
    setShare(null)
    setStatus("")
    void makeStoryFragment(snapshot).then(
      (fragment) => {
        if (request === generation.current) {
          setShare({ link: `https://ts0.app/$${fragment}` })
        }
      },
      (error: unknown) => {
        if (request === generation.current) {
          setShare({
            error:
              error instanceof Error
                ? error.message
                : "Could not create a share link.",
          })
        }
      }
    )
  }

  async function copy(link: string) {
    const request = generation.current
    try {
      await navigator.clipboard.writeText(link)
      if (request === generation.current) {
        setStatus("Link copied.")
      }
    } catch {
      if (request === generation.current) {
        input.current?.focus()
        input.current?.select()
        setStatus("Link selected. Copy it from the field.")
      }
    }
  }

  return (
    <Dialog onOpenChange={onOpenChange}>
      <DialogTrigger
        className="studio-icon-button"
        aria-label="Share"
        title="Share"
      >
        <Share aria-hidden="true" />
      </DialogTrigger>
      <DialogBackdrop />
      <DialogContent className="story-share-dialog">
        <DialogTitle>Share on ts0.app</DialogTitle>
        <DialogDescription>
          The link contains a compressed copy of this report, its components and
          its filters.
        </DialogDescription>
        {share === null ? (
          <p role="status">Creating link…</p>
        ) : "error" in share ? (
          <p className="inline-error" role="alert">
            {share.error}
          </p>
        ) : (
          <>
            <Field>
              <FieldLabel>Share link</FieldLabel>
              <Input ref={input} value={share.link} readOnly />
            </Field>
            <p className="story-share-status" role="status">
              {status}
            </p>
          </>
        )}
        <div className="story-dialog-actions">
          <DialogClose>Done</DialogClose>
          {share && "link" in share && (
            <>
              <Button
                render={
                  <a
                    href={share.link}
                    target="_blank"
                    rel="noopener noreferrer"
                  />
                }
              >
                Open on ts0.app
              </Button>
              <Button onClick={() => copy(share.link)} data-variant="solid">
                Copy link
              </Button>
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}

export { ShareStory }
