import milestones from "./data/milestones.json"
import nights from "./data/nights.json"

const datasets = { nights, milestones }

const units = {
  hotNights: "count of nights at or above 24 °C",
  canopy: "percent tree cover",
  coolingSites: "count of modeled cooling sites",
  residentsPerHectare: "residents per hectare",
}

function describeDataset(name: string) {
  if (!Object.hasOwn(datasets, name)) {
    return { ok: false as const, error: `Unknown dataset "${name}".` }
  }
  const rows = datasets[name as keyof typeof datasets]
  return {
    name,
    rowCount: rows.length,
    columns: Object.entries(rows[0]).map(([field, value]) => ({
      field,
      type: typeof value,
      unit: units[field as keyof typeof units],
    })),
    sample: rows.slice(0, 3),
    source: "Deterministic synthetic data for an imaginary city.",
  }
}

function listDatasets() {
  return Object.keys(datasets).map(describeDataset)
}

export { datasets, describeDataset, listDatasets }
