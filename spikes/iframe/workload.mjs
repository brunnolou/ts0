const rows = Array.from({ length: 20 }, (_, i) =>
  i === 19 ? "Reconciliation complete" : `Line item ${i + 1}`
)
const value = "24 approvals"
const tallValue = "24 approvals\nReview required"
const title = "Quarterly review"

function makeData(count) {
  return Array.from({ length: count }, (_, i) => ({
    id: `review-${i + 1}`,
    title: `${title} ${i + 1}`,
    value,
    rows,
  }))
}

export { makeData, rows, tallValue, value }
