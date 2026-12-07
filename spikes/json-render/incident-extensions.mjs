function incidentState({ incidents, now }) {
  return {
    incidents: incidents.toSorted((a, b) => b.severity - a.severity),
    openCount: incidents.filter((incident) => incident.open).length,
    now,
  }
}

const functions = {
  minutesOpen: ({ now, openedAt }) => Math.floor((now - openedAt) / 60_000),
}

export { functions, incidentState }
