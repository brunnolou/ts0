"use client"

import type { Data } from "@ts0/core"
import { Ts0View, type CatalogConfig, type Ts0ViewProps } from "@ts0/react"
import { createContext, useContext, useRef, type RefObject } from "react"

const CommittedState = createContext<RefObject<Data> | null>(null)

function GuestView<C extends CatalogConfig>({
  defaultState,
  onStateChange,
  ...props
}: Ts0ViewProps<C> & { defaultState: Data }) {
  const committed = useRef(defaultState)
  return (
    <CommittedState.Provider value={committed}>
      <Ts0View<C>
        {...props}
        defaultState={defaultState}
        onStateChange={(state, action) => {
          committed.current = state
          onStateChange?.(state, action)
        }}
      />
    </CommittedState.Provider>
  )
}

function fieldOf(state: Data, field: string): Data | undefined {
  return (state as Readonly<Record<string, Data>>)[field]
}

function useCommittedChange<T extends Data>(
  field: string,
  dispatch: (value: T) => boolean
) {
  const committed = useContext(CommittedState)
  return (value: Data, details: { cancel(): void }) => {
    // Ts0View reports reducer completion synchronously, including no-ops.
    if (
      !dispatch(value as T) ||
      JSON.stringify(fieldOf(committed!.current, field)) !==
        JSON.stringify(value)
    ) {
      details.cancel()
    }
  }
}

export { fieldOf, GuestView, useCommittedChange }
