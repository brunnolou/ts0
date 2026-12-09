"use client"

import { Button } from "@ui-sdk/react/button"
import { Textarea } from "@ui-sdk/react/textarea"
import { useEffect, useRef, useState, type ReactNode } from "react"

const editorButton =
  "h-auto min-h-9 rounded-none border px-3 py-1 text-xs font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
const secondaryButton = `${editorButton} border-[#8b929f] bg-transparent text-[#eceef4] hover:border-brand hover:bg-white/10`

function GuestSourceEditor({
  file,
  source,
  original,
  header,
  onRun,
  children,
}: {
  file: string
  source: string
  original: string
  header?: ReactNode
  onRun: (source: string) => boolean | void
  children: ReactNode
}) {
  const [draft, setDraft] = useState<string | null>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const editor = useRef<HTMLTextAreaElement>(null)
  const editing = draft !== null

  useEffect(() => {
    if (editing) {
      editor.current?.focus()
    }
  }, [editing])

  function close() {
    setDraft(null)
    trigger.current?.focus()
  }

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/15 px-4 py-2 sm:px-6">
        <div className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-2">
          {header}
        </div>
        <Button
          ref={trigger}
          type="button"
          aria-label={`${editing ? "Cancel editing" : "Edit source"} · ${file}`}
          aria-expanded={editing}
          className={secondaryButton}
          onClick={() => (editing ? close() : setDraft(source))}
        >
          {editing ? "Cancel" : "Edit source"}
        </Button>
      </div>
      {draft === null ? (
        children
      ) : (
        <form
          className="flex min-w-0 flex-1 flex-col gap-3 p-4 sm:px-6"
          onSubmit={(event) => {
            event.preventDefault()
            if (onRun(draft) !== false) {
              close()
            }
          }}
        >
          <Textarea
            ref={editor}
            aria-label={`Guest source · ${file}`}
            value={draft}
            onValueChange={setDraft}
            submitShortcut="mod+enter"
            autoCapitalize="off"
            autoComplete="off"
            spellCheck={false}
            maxLength={65_536}
            wrap="off"
            rows={Math.min(14, Math.max(6, source.split("\n").length))}
            className="block h-auto w-full max-w-none resize-y rounded-none border border-[#8b929f] bg-[#16181e] px-3 py-2 font-mono text-base leading-6 text-[#eceef4] caret-brand focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand sm:text-[13px]"
          />
          <div className="flex flex-wrap gap-2">
            <Button
              type="submit"
              aria-label={`Run code · ${file}`}
              className={`${editorButton} border-brand bg-brand text-brand-ink hover:bg-brand/85`}
            >
              Run code
            </Button>
            {draft !== original && (
              <Button
                type="button"
                aria-label={`Restore original · ${file}`}
                className={secondaryButton}
                onClick={() => setDraft(original)}
              >
                Restore original
              </Button>
            )}
          </div>
        </form>
      )}
    </>
  )
}

export { GuestSourceEditor }
