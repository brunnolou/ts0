import { createContext, createElement, useContext, useId } from "react"
import type { ComponentType, ReactNode, MouseEvent } from "react"

const Scope = createContext<string | null>(null)

/** Each mounted guest owns a separate DOM identifier namespace. */
function PrSemanticScope({ children }: { readonly children: ReactNode }) {
  const id = useId()
  return createElement(Scope.Provider, { value: `ts0-${id}-` }, children)
}

function scopedComponent(Component: ComponentType<any>): ComponentType<any> {
  return function Scoped({ id, htmlFor, href, ...props }: Record<string, any>) {
    const scope = useContext(Scope)
    if (
      (id !== undefined || htmlFor !== undefined || href !== undefined) &&
      scope === null
    ) {
      throw new TypeError(
        "Local DOM references require a mounted PR view scope."
      )
    }
    return createElement(Component, {
      ...props,
      ...(id !== undefined && { id: `${scope}${id}` }),
      ...(htmlFor !== undefined && { htmlFor: `${scope}${htmlFor}` }),
      ...(href !== undefined && {
        href: `#${scope}${href.slice(1)}`,
        onClick: (event: MouseEvent<HTMLAnchorElement>) => {
          event.preventDefault()
          // The generated id can only name a target inside this view's namespace.
          const target = event.currentTarget.ownerDocument.getElementById(
            `${scope}${href.slice(1)}`
          )
          target?.scrollIntoView?.()
          target?.focus({ preventScroll: true })
        },
      }),
    })
  }
}

export { PrSemanticScope, scopedComponent }
