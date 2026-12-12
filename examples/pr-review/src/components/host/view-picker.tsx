"use client"

import { useState } from "react"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
} from "@/components/ui/select"
import type { PrViewSnapshot, PrViewStore } from "@/runtime/view-store"

function ViewPicker({
  store,
  snapshot,
  onSelect,
}: {
  store: PrViewStore
  snapshot: PrViewSnapshot
  onSelect: () => void
}) {
  const [naming, setNaming] = useState(false)
  const [name, setName] = useState("")
  const active = snapshot.views.find((v) => v.id === snapshot.activeViewId)
  return (
    <>
      <Select
        value={snapshot.activeViewId}
        onValueChange={(id) => {
          if (id) {
            onSelect()
            store.selectView(id)
          }
        }}
      >
        <SelectTrigger
          aria-label="Current view"
          className="w-full min-w-0 justify-between"
        >
          <span className="truncate">
            {active?.name}
            {snapshot.dirty ? " · Unsaved edits" : ""}
          </span>
        </SelectTrigger>
        <SelectContent>
          {[true, false].map((builtin) => (
            <SelectGroup key={String(builtin)}>
              <SelectLabel>
                {builtin ? "Built-in presets" : "Your saved views"}
              </SelectLabel>
              {snapshot.views
                .filter((v) => v.builtin === builtin)
                .map((v) => (
                  <SelectItem key={v.id} value={v.id}>
                    {v.name}
                  </SelectItem>
                ))}
            </SelectGroup>
          ))}
        </SelectContent>
      </Select>
      <Button
        size="xs"
        variant="outline"
        onClick={() => {
          setName("")
          setNaming(true)
        }}
      >
        Save as new view
      </Button>
      {!active?.builtin ? (
        <Button
          size="xs"
          variant="outline"
          disabled={!snapshot.dirty}
          onClick={() => store.updateView()}
        >
          Update view
        </Button>
      ) : null}
      <Dialog open={naming} onOpenChange={setNaming}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Save as new view</DialogTitle>
            <DialogDescription>
              Save a copy of the current draft. Built-in presets stay unchanged.
            </DialogDescription>
          </DialogHeader>
          <form
            className="flex flex-col gap-3"
            onSubmit={(event) => {
              event.preventDefault()
              if (name.trim()) {
                onSelect()
                store.saveAs(name)
                setNaming(false)
              }
            }}
          >
            <label htmlFor="view-name">View name</label>
            <input
              id="view-name"
              autoFocus
              maxLength={100}
              value={name}
              onChange={(event) => setName(event.target.value)}
              className="rounded border p-2"
            />
            <Button type="submit" disabled={!name.trim()}>
              Save view
            </Button>
          </form>
        </DialogContent>
      </Dialog>
    </>
  )
}

export { ViewPicker }
