import { writeFile } from "node:fs/promises"

const districts = [
  [
    "Bayfront",
    "Breakwater",
    "Ferry Point",
    "Glassworks",
    "Lighthouse",
    "Marina",
    "Salt Quay",
    "West Pier",
  ],
  [
    "Canal Steps",
    "Foundry",
    "Lockside",
    "Market Bend",
    "Mill Court",
    "Old Basin",
    "Towpath",
    "Warehouse Row",
  ],
  [
    "Cedar Hill",
    "Fernbank",
    "High Commons",
    "Juniper",
    "Lookout",
    "North Slope",
    "Orchard",
    "Pine Terrace",
  ],
]
const zones = ["Harbor", "Canal", "Ridge"]
const years = Array.from({ length: 12 }, (_, i) => 2013 + i)

const nights = years.flatMap((year, t) =>
  districts.flatMap((names, z) =>
    names.map((district, i) => {
      const canopy = 12 + z * 10 + ((i * 13 + z * 5) % 17)
      const addedHeat = [0.55, 1.65, 0.63][z] * t
      return {
        district,
        zone: zones[z],
        year,
        hotNights: Math.round(
          33 - canopy * 0.54 + addedHeat + ((i * 7 + t * 7 + z * 3) % 9) - 4
        ),
        canopy,
        coolingSites: Math.floor((i + z * 2 + t) / 5),
        residentsPerHectare: 61 + (2 - z) * 28 + ((i * 17 + z * 7) % 43),
      }
    })
  )
)

const milestones = [
  {
    year: 2013,
    title: "Start at the water",
    detail:
      "The harbor starts out warmer than the canal. Sparse canopy and the simulated waterfront baseline put the docks at the top.",
  },
  {
    year: 2017,
    title: "The gap closes",
    detail:
      "The canal and harbor are almost level. The same citywide average could hide how fast the canal is changing.",
  },
  {
    year: 2020,
    title: "The canal pulls ahead",
    detail:
      "Heat accumulates fastest along the canal. Inland, the ridge still has the fewest hot nights.",
  },
  {
    year: 2024,
    title: "One city, three summers",
    detail:
      "By the end of the series, the canal is warmest after sunset. Follow the separation between the bars as you scroll back.",
  },
]

for (const [name, rows] of Object.entries({ nights, milestones })) {
  await writeFile(
    new URL(`../src/data/${name}.json`, import.meta.url),
    JSON.stringify(rows, null, 2) + "\n"
  )
}
