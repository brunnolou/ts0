"use client"

import { RotateCcwIcon, Undo2Icon } from "lucide-react"
import { Component } from "react"
import type { ErrorInfo, ReactNode } from "react"
import { Ts0Logo } from "@/components/github/ts0-logo"
import { Button } from "@/components/ui/button"

type RuntimeErrorBoundaryProps = {
  /** A new key, such as the view revision, clears a caught error. */
  readonly resetKey: unknown
  readonly canRestore: boolean
  readonly onRestore: () => void
  readonly onReset: () => void
  readonly onError?: (error: Error) => void
  readonly children: ReactNode
}

type RuntimeErrorBoundaryState = {
  readonly error: Error | undefined
  readonly resetKey: unknown
}

/**
 * Catches a crash inside the guest view, so the host shell keeps running and
 * offers a way back.
 */
class RuntimeErrorBoundary extends Component<
  RuntimeErrorBoundaryProps,
  RuntimeErrorBoundaryState
> {
  state: RuntimeErrorBoundaryState = {
    error: undefined,
    resetKey: this.props.resetKey,
  }

  static getDerivedStateFromError(
    error: unknown
  ): Partial<RuntimeErrorBoundaryState> {
    return {
      error: error instanceof Error ? error : new Error(String(error)),
    }
  }

  static getDerivedStateFromProps(
    props: RuntimeErrorBoundaryProps,
    state: RuntimeErrorBoundaryState
  ): Partial<RuntimeErrorBoundaryState> | null {
    return props.resetKey === state.resetKey
      ? null
      : { error: undefined, resetKey: props.resetKey }
  }

  componentDidCatch(error: Error, _info: ErrorInfo) {
    this.props.onError?.(error)
  }

  render() {
    const { error } = this.state
    if (error === undefined) {
      return this.props.children
    }
    const { canRestore, onRestore, onReset } = this.props
    return (
      <div className="flex min-h-[60vh] items-center justify-center p-6">
        <div
          role="alert"
          className="ts0-host-surface flex w-full max-w-md flex-col gap-3 rounded-lg border p-4"
        >
          <div className="flex items-center gap-2">
            <Ts0Logo size={18} />
            <span className="font-mono text-xs text-muted-foreground">
              ts0 host · view crashed
            </span>
          </div>
          <p className="text-sm">
            The guest view stopped rendering. The host shell is unaffected.
          </p>
          <p className="max-h-32 overflow-auto rounded-md border bg-card px-2 py-1.5 font-mono text-xs break-words text-destructive">
            {error.message}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" disabled={!canRestore} onClick={onRestore}>
              <Undo2Icon />
              Restore previous view
            </Button>
            <Button size="sm" variant="outline" onClick={onReset}>
              <RotateCcwIcon />
              Reset to Default PR
            </Button>
          </div>
        </div>
      </div>
    )
  }
}

export { RuntimeErrorBoundary }
export type { RuntimeErrorBoundaryProps }
