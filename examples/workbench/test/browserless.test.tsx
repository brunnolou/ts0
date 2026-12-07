import { renderToString } from "react-dom/server"
import { SectionStream, Ts0View } from "@ts0/react"
import { expect, it } from "vitest"
import { components } from "../src/catalog/components"
import {
  compileRank,
  compileSlot,
  rankIncidents,
  fencedChunks,
  viewOptions,
} from "../src/guests/programs"
import { rankSource, slots, widgetSources } from "../src/guests/sources"
import { createWorkbenchState } from "../src/state/workbench-store"
import { Workbench } from "../src/workbench"

it("renders the initial workbench and an individual Ts0View without browser globals", () => {
  expect(typeof window).toBe("undefined")
  expect(typeof document).toBe("undefined")
  const { data } = rankIncidents(
    compileRank(rankSource),
    createWorkbenchState()
  )
  const markup = renderToString(
    <Ts0View
      view={compileSlot(widgetSources.inspector)}
      components={components}
      data={data}
    />
  )
  expect(markup).toContain("Payment gateway timeouts")
  expect(markup).not.toMatch(/<script|<style| style=/)
  const dashboard = renderToString(<Workbench />)
  expect(dashboard).toContain("Enterprise Churn Triage")
  expect(dashboard).toContain("Regional exposure")
  expect(dashboard).toContain("Northstar Bank")
  expect(dashboard).not.toMatch(/<script|<style| style=/)
})

it("renders SectionStream placeholders on the server without starting the browser stream", () => {
  const stream = fencedChunks(widgetSources, 0)
  const markup = renderToString(
    <SectionStream
      {...viewOptions}
      components={components}
      stream={stream}
      slots={slots}
      placeholder={<span>Loading widget</span>}
    />
  )
  expect(markup.match(/Loading widget/g)).toHaveLength(4)
  expect(markup).not.toContain("Active incidents")
})
