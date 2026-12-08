// The report streams in while it is written, in source order: state, data
// helpers, the view, its shared parts, then each section in reading order.
// Every function here is guest code. Edit, replace or remove it, or add more.

type District = {
  district: string
  zone: string
  year: number
  hotNights: number
  canopy: number
  coolingSites: number
  residentsPerHectare: number
}

type Milestone = { year: number; title: string; detail: string }
type State = {
  zones: string[]
  history: string[][]
  year: string | null
  yearOpen: boolean
  yearQuery: string
  sort: string
  coverage: number
  sitesOnly: boolean
  step: string
}
type StoryData = {
  datasets: { nights: District[]; milestones: Milestone[] }
}

export function initialState() {
  return {
    zones: [],
    history: [],
    year: "2024",
    yearOpen: false,
    yearQuery: "",
    sort: "hotNights:desc",
    coverage: 0,
    sitesOnly: false,
    step: "2013",
  }
}

export function reducer(state: State, action) {
  if (action.type === "toggleZone") {
    const zone = action.payload.zone
    if (state.zones.includes(zone) === action.value) {
      return state
    }
    const selection = action.value
      ? [...state.zones, zone]
      : state.zones.filter((name) => name !== zone)
    return {
      ...state,
      zones: selection,
      history: [...state.history, state.zones].slice(-20),
    }
  }
  if (action.type === "undo" && state.history.length > 0) {
    return {
      ...state,
      zones: state.history[state.history.length - 1],
      history: state.history.slice(0, -1),
    }
  }
  if (action.type === "setYear") {
    return { ...state, year: action.value }
  }
  if (action.type === "setYearOpen") {
    return { ...state, yearOpen: action.value }
  }
  if (action.type === "setYearQuery") {
    return { ...state, yearQuery: action.value }
  }
  if (action.type === "setCoverage") {
    return { ...state, coverage: action.value }
  }
  if (action.type === "setSitesOnly") {
    return { ...state, sitesOnly: action.value }
  }
  if (action.type === "sort") {
    const field = action.value
    return {
      ...state,
      sort: field + (state.sort === field + ":asc" ? ":desc" : ":asc"),
    }
  }
  if (action.type === "setStep") {
    return { ...state, step: action.value }
  }
  return state
}

// Data helpers. The view calls them, so they come first.

const zones = ["Harbor", "Canal", "Ridge"]
const years = [
  "2013",
  "2014",
  "2015",
  "2016",
  "2017",
  "2018",
  "2019",
  "2020",
  "2021",
  "2022",
  "2023",
  "2024",
]
const columns = [
  { field: "district", label: "District" },
  { field: "zone", label: "Zone" },
  { field: "hotNights", label: "Hot nights" },
  { field: "canopy", label: "Canopy %" },
  { field: "coolingSites", label: "Cooling sites" },
  { field: "residentsPerHectare", label: "Residents / ha" },
]
const source = "Illustrative data · synthetic district survey"
const mutedClass = "text-[#625e51] dark:text-[#bcb3a0]"
const accentClass = "text-[#963b28] dark:text-[#ff9a79]"

function mean(sum: number, count: number) {
  return Math.round((sum / count) * 10) / 10
}

function trendPoints(rows: District[]) {
  let trend = []
  let year = rows[0].year
  let harbor = 0
  let canal = 0
  let ridge = 0
  let harborCount = 0
  let canalCount = 0
  let ridgeCount = 0
  for (const row of rows) {
    if (row.year !== year) {
      trend = [
        ...trend,
        {
          year,
          Harbor: mean(harbor, harborCount),
          Canal: mean(canal, canalCount),
          Ridge: mean(ridge, ridgeCount),
        },
      ]
      year = row.year
      harbor = 0
      canal = 0
      ridge = 0
      harborCount = 0
      canalCount = 0
      ridgeCount = 0
    }
    if (row.zone === "Harbor") {
      harbor = harbor + row.hotNights
      harborCount = harborCount + 1
    } else if (row.zone === "Canal") {
      canal = canal + row.hotNights
      canalCount = canalCount + 1
    } else {
      ridge = ridge + row.hotNights
      ridgeCount = ridgeCount + 1
    }
  }
  return [
    ...trend,
    {
      year,
      Harbor: mean(harbor, harborCount),
      Canal: mean(canal, canalCount),
      Ridge: mean(ridge, ridgeCount),
    },
  ]
}

export function View({ datasets }: StoryData, state: State) {
  const rows = datasets.nights
  const trend = trendPoints(rows)
  const latest = rows.filter((row) => row.year === 2024)
  return (
    <article className="mx-auto max-w-[930px] px-[clamp(20px,6.5vw,84px)] pt-[clamp(42px,6vw,80px)] pb-[118px]">
      <Masthead />
      <AfterSunset trend={trend} latest={latest} />
      <CanalTrend trend={trend} />
      <ShadePattern latest={latest} />
      <GapSteps
        trend={trend}
        milestones={datasets.milestones}
        step={state.step}
      />
      <DistrictLookup rows={rows} latest={latest} state={state} />
      <Closing />
      <Method />
    </article>
  )
}

// Shared parts. Each section below composes them.

function Section({ title, children }) {
  return (
    <section className="mt-[62px] first-of-type:mt-[35px] first-of-type:border-t first-of-type:border-solid first-of-type:border-[#cdc5b5] first-of-type:pt-[27px] dark:first-of-type:border-[#4c483e]">
      <h2 className="mb-3 font-serif font-normal text-balance text-[clamp(2rem,3.5vw,3rem)] leading-[1.06] tracking-[-0.028em]">
        {title}
      </h2>
      {children}
    </section>
  )
}

function Prose({ children }) {
  return <p className="max-w-prose text-base leading-[1.75]">{children}</p>
}

function Stat({ value, label, children }) {
  return (
    <div className="min-w-0 border-t border-solid border-[#963b28] pt-[14px] dark:border-[#ff9a79]">
      <strong className="block font-serif font-normal text-[clamp(2.4rem,5vw,4rem)] leading-none tabular-nums text-[#963b28] dark:text-[#ff9a79]">
        {value}
      </strong>
      <span className="mt-2 block text-xs font-semibold text-[#625e51] dark:text-[#bcb3a0]">
        {label}
      </span>
      {children}
    </div>
  )
}

function Sparkline({ values, label }) {
  const width = 120
  const height = 32
  const low = values.reduce((a, b) => Math.min(a, b))
  const range = values.reduce((a, b) => Math.max(a, b)) - low || 1
  const x = (index) => Math.round((index / (values.length - 1)) * width)
  const y = (value) => Math.round(height - 3 - ((value - low) / range) * 26)
  const end = values.length - 1
  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label={label}
      className="mt-3 block h-8 w-[120px] overflow-visible fill-none stroke-[#963b28] dark:stroke-[#ff9a79]"
    >
      <polyline
        points={values.map((value, i) => `${x(i)},${y(value)}`).join(" ")}
        strokeWidth={1.5}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle
        cx={x(end)}
        cy={y(values[end])}
        r={2.5}
        className="fill-[#963b28] dark:fill-[#ff9a79]"
      >
        <title>{String(values[end])}</title>
      </circle>
    </svg>
  )
}

function Figure({ title, caption, source, children }) {
  return (
    <figure className="mb-3 mt-6 min-w-0 border-t border-solid border-[#cdc5b5] pt-[14px] first:mt-0 dark:border-[#4c483e]">
      <h3 className="text-[17px] [font-weight:650]">{title}</h3>
      {children}
      <figcaption className="text-xs leading-[1.55] text-[#625e51] dark:text-[#bcb3a0]">
        {caption}
        <span className="mt-[5px] block text-[11px]">{source}</span>
      </figcaption>
    </figure>
  )
}

function Toggle({ label, checked, onCheckedChange }) {
  return (
    <Field className="mb-1 flex-row items-center gap-2 text-xs font-semibold text-[#625e51] dark:text-[#bcb3a0]">
      <Switch checked={checked} onCheckedChange={onCheckedChange}>
        <SwitchThumb />
      </Switch>
      <FieldLabel>{label}</FieldLabel>
    </Field>
  )
}

function Picker({
  label,
  placeholder,
  options,
  value,
  open,
  query,
  onValueChange,
  onOpenChange,
  onQueryChange,
}) {
  return (
    <Select
      value={value}
      onValueChange={onValueChange}
      open={open}
      onOpenChange={onOpenChange}
      query={query}
      onQueryChange={onQueryChange}
    >
      <SelectLabel>{label}</SelectLabel>
      <SelectTrigger>
        <SelectValue placeholder={placeholder}>{value}</SelectValue>
      </SelectTrigger>
      <SelectContent keepMounted>
        {options.map((option) => (
          <SelectItem key={option} value={option}>
            {option}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

function RangeSlider({ label, value, min, max, step, onValueChange }) {
  return (
    <Slider
      value={value}
      min={min}
      max={max}
      step={step}
      onValueChange={onValueChange}
    >
      <div className="mb-1 flex items-center justify-between gap-2 text-xs font-semibold text-[#625e51] dark:text-[#bcb3a0]">
        {label}
        <SliderValue />
      </div>
      <SliderControl>
        <SliderTrack>
          <SliderIndicator />
          <SliderThumb aria-label={label} />
        </SliderTrack>
      </SliderControl>
    </Slider>
  )
}

// Sections, in reading order.

function Masthead() {
  return (
    <>
      <h1 className="max-w-[740px] font-serif font-normal text-balance text-[clamp(2.9rem,8.5vw,4.7rem)] md:text-[clamp(3rem,6.2vw,5.75rem)] leading-[0.96] tracking-[-0.04em]">
        When the city can’t cool down
      </h1>
      <p
        className={
          "mt-6 max-w-[46ch] text-[clamp(1.13rem,2.15vw,1.45rem)] leading-[1.45] " +
          mutedClass
        }
      >
        After sunset, three parts of an imaginary city tell three very different
        stories about heat.
      </p>
      <p className="mt-6 inline-block text-xs [font-weight:650]">
        Data desk · December 2026
      </p>
      <p
        className={
          "ml-3 mt-6 inline-block border-l border-solid border-[#cdc5b5] pl-3 text-xs [font-weight:650] dark:border-[#4c483e] " +
          accentClass
        }
      >
        Illustrative data
      </p>
    </>
  )
}

function AfterSunset({ trend, latest }) {
  const first = trend[0]
  const last = trend[trend.length - 1]
  return (
    <Section title="The hours after sunset">
      <Prose>
        In the summer of 2013, the Harbor was the warmest part of our fictional
        city after dark. Twelve years of simulated weather later, the Canal had
        taken its place. The Ridge stayed cooler than both.
      </Prose>
      <div className="mb-[18px] mt-[25px] grid gap-4 sm:grid-cols-3">
        <Stat value={String(latest.length)} label="Districts in the survey" />
        <Stat value={String(years.length)} label="Years in the series" />
        <Stat
          value={`+${Math.round(last.Canal - first.Canal)}`}
          label="Hot nights in the Canal, 2013–24"
        >
          <Sparkline
            values={trend.map((point) => point.Canal)}
            label="Canal hot nights per district, one point per year"
          />
        </Stat>
      </div>
    </Section>
  )
}

function CanalTrend({ trend }) {
  return (
    <Section title="The canal falls out of step">
      <Prose>
        One citywide figure would smooth over the divergence. The Canal gains
        hot nights more quickly than either the Harbor or the Ridge in this
        simulation.
      </Prose>
      <Figure
        title="Average hot nights per district"
        caption="Each line averages eight districts in one zone. A hot night is one that stays at or above 24 °C."
        source={source}
      >
        <LineChart
          rows={trend}
          x="year"
          y="Harbor"
          series={zones}
          yLabel="Hot nights"
        />
      </Figure>
    </Section>
  )
}

function ShadePattern({ latest }) {
  const scatter = latest.map((row) => ({
    district: row.district,
    canopy: row.canopy,
    [row.zone]: row.hotNights,
  }))
  return (
    <Section title="Shade marks a different pattern">
      <Prose>
        In the final year, districts with more trees tend to record fewer hot
        nights. The downslope is visible across the city, with exceptions within
        each zone.
      </Prose>
      <Figure
        title="Canopy and hot nights in 2024"
        caption="Each point represents one district. The relationship is built into the simulated data. It cannot establish the effect of trees in a real city."
        source={source}
      >
        <ScatterChart
          rows={scatter}
          x="canopy"
          y="Harbor"
          series={zones}
          xLabel="Canopy (%)"
          yLabel="Hot nights"
          pointLabel="district"
        />
      </Figure>
    </Section>
  )
}

function GapSteps({ trend, milestones, step }) {
  const stepYear = Number(step)
  const snapshot = trend.find((point) => point.year === stepYear) ?? trend[0]
  const bars = zones.map((name) => ({ zone: name, nights: snapshot[name] }))
  return (
    <Section title="Watch the gap move">
      <Prose>
        Scroll through four summers to see which zone spends the most nights
        above the threshold.
      </Prose>
      <Scrolly value={String(snapshot.year)} onStep={{ type: "setStep" }}>
        <Figure
          title={`Hot nights in ${snapshot.year}`}
          caption="Zone averages · same scale across all four years"
          source={source}
        >
          <BarChart
            rows={bars}
            x="zone"
            y="nights"
            yLabel="Hot nights"
            yMax={50}
          />
        </Figure>
        {milestones.map((moment) => (
          <Step
            key={moment.year}
            id={String(moment.year)}
            label={String(moment.year)}
            title={moment.title}
          >
            {moment.detail}
          </Step>
        ))}
      </Scrolly>
    </Section>
  )
}

function DistrictLookup({ rows, latest, state }) {
  const { year, sort, coverage, sitesOnly } = state
  const selectedYear = Number(year ?? "2024")
  const [sortField, direction] = sort.split(":")
  const sign = direction === "asc" ? 1 : -1
  const yearRows =
    selectedYear === 2024
      ? latest
      : rows.filter((row) => row.year === selectedYear)
  const ordered = yearRows
    .filter(
      (row) =>
        (state.zones.length === 0 || state.zones.includes(row.zone)) &&
        row.canopy >= coverage &&
        (!sitesOnly || row.coolingSites > 0)
    )
    .toSorted((left, right) => {
      const a = left[sortField]
      const b = right[sortField]
      return a < b ? -sign : a > b ? sign : 0
    })
  return (
    <Section title="Look up a district">
      <Prose>
        Pick zones and a year, or narrow the list by canopy and cooling sites.
        Select a column heading to change the sort order.
      </Prose>
      <div className="mb-[18px] mt-[25px] flex flex-wrap items-end gap-x-[26px] gap-y-[18px]">
        <div className="flex flex-col gap-1">
          <p className="text-xs font-semibold">Zones</p>
          <div className="flex flex-wrap gap-3">
            {zones.map((zone) => (
              <Toggle
                label={zone}
                checked={state.zones.includes(zone)}
                onCheckedChange={{ type: "toggleZone", payload: { zone } }}
              />
            ))}
          </div>
        </div>
        <Button
          onClick={{ type: "undo" }}
          disabled={state.history.length === 0}
        >
          Undo last filter change
        </Button>
        <Picker
          label="Year"
          placeholder="Latest year"
          options={years}
          value={year}
          open={state.yearOpen}
          query={state.yearQuery}
          onValueChange={{ type: "setYear" }}
          onOpenChange={{ type: "setYearOpen" }}
          onQueryChange={{ type: "setYearQuery" }}
        />
        <RangeSlider
          label="Minimum canopy (%)"
          value={coverage}
          min={0}
          max={50}
          step={5}
          onValueChange={{ type: "setCoverage" }}
        />
        <Toggle
          label="Has a cooling site"
          checked={sitesOnly}
          onCheckedChange={{ type: "setSitesOnly" }}
        />
      </div>
      <DataTable
        label="District observations"
        rows={ordered}
        columns={columns}
        rowKey="district"
        sort={sort}
        onSort={{ type: "sort" }}
      />
    </Section>
  )
}

function Closing() {
  return (
    <Section title="A different map after dark">
      <blockquote
        className={
          "mb-[19px] font-serif font-normal text-balance text-[clamp(1.9rem,3.6vw,3.05rem)] leading-[1.12] tracking-[-0.03em] " +
          accentClass
        }
      >
        Which places stay hot after sunset depends on where and when you look.
      </blockquote>
      <Prose>
        A different average can change the story you tell. Try reading the table
        by tree cover, then switch to an earlier year and see which names move
        up.
      </Prose>
    </Section>
  )
}

function Method() {
  return (
    <Section title="How the data was made">
      <Prose>
        All 288 observations and the four milestones were generated for this
        example. The districts and their weather are fictional. The generator
        assigns a canopy level, a warming trend and deterministic variation to
        each district. Cooling sites and density are illustrative fields.
      </Prose>
    </Section>
  )
}
