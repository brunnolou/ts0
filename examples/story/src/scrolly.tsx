import {
  Children,
  createContext,
  Fragment,
  isValidElement,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
} from "react"
import type { ReactNode } from "react"
import type { Props } from "./catalog"
import type { MarkProps } from "./story-changes"

const ActiveStep = createContext("")

function Step({
  id,
  label,
  title,
  children,
  ...marks
}: Props<"Step"> & MarkProps) {
  const active = useContext(ActiveStep)
  return (
    <section
      className="step"
      data-step={id}
      {...marks}
      aria-current={active === id ? "step" : undefined}
    >
      <div className="step-body">
        <p className="step-year">{label}</p>
        <h3>{title}</h3>
        <p>{children}</p>
      </div>
    </section>
  )
}

function partition(
  children: ReactNode,
  graphics: ReactNode[],
  steps: ReactNode[]
) {
  Children.forEach(children, (node) => {
    if (
      isValidElement<{ children: ReactNode }>(node) &&
      node.type === Fragment
    ) {
      partition(node.props.children, graphics, steps)
    } else if (isValidElement(node) && node.type === Step) {
      steps.push(node)
    } else {
      graphics.push(node)
    }
  })
}

function Scrolly({
  children,
  value,
  onStep,
  ...marks
}: Props<"Scrolly"> & MarkProps) {
  const latest = useRef({ onStep, value })
  useLayoutEffect(() => {
    latest.current = { onStep, value }
  }, [onStep, value])
  const stack = useRef<HTMLDivElement>(null)
  const graphics: ReactNode[] = []
  const steps: ReactNode[] = []
  partition(children, graphics, steps)
  const stepIds = JSON.stringify(
    steps.map((step) =>
      isValidElement<Props<"Step">>(step) ? [step.key, step.props.id] : null
    )
  )

  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const id = (entry.target as HTMLElement).dataset.step
          const { onStep, value } = latest.current
          if (entry.isIntersecting && id !== undefined && id !== value) {
            onStep(id)
          }
        }
      },
      { rootMargin: "-48% 0px -49% 0px" }
    )
    for (const node of stack.current?.children ?? []) {
      observer.observe(node)
    }
    return () => observer.disconnect()
  }, [stepIds])

  return (
    <div className="scrolly" {...marks}>
      <div className="sticky-graphic" aria-live="polite">
        {Children.toArray(graphics)}
      </div>
      <div className="step-stack" ref={stack}>
        <ActiveStep value={value}>{Children.toArray(steps)}</ActiveStep>
      </div>
    </div>
  )
}

export { Scrolly, Step }
