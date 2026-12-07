function listData({ incidents, now }) {
  const rows = incidents
    .filter(({ open }) => open)
    .sort((a, b) => b.severity - a.severity)
  return { rows, openCount: rows.length, now }
}

function minutesOpen({ now, openedAt }) {
  return Math.floor((now - openedAt) / 60_000)
}

export { listData, minutesOpen }
