import { Button } from "@ui-sdk/react/button"
import type { Props } from "./catalog"
import type { MarkProps } from "./story-changes"

function DataTable({
  label,
  rows,
  columns,
  rowKey,
  sort,
  onSort,
  ...marks
}: Props<"DataTable"> & MarkProps) {
  const [sortField, direction] = sort.split(":")
  return (
    <div className="table-block" {...marks}>
      <p className="table-count" aria-live="polite">
        {rows.length} {rows.length === 1 ? "row" : "rows"}
      </p>
      <div className="table-scroll" tabIndex={0} aria-label={label}>
        <table aria-label={label}>
          <thead>
            <tr>
              {columns.map(({ field, label }) => {
                const active = sortField === field
                const ascending = direction === "asc"
                return (
                  <th
                    scope="col"
                    key={field}
                    aria-sort={
                      active
                        ? ascending
                          ? "ascending"
                          : "descending"
                        : undefined
                    }
                  >
                    <Button onClick={() => onSort(field)}>
                      {label}
                      {active && (
                        <span
                          aria-hidden="true"
                          className={ascending ? "sort-up" : "sort-down"}
                        />
                      )}
                    </Button>
                  </th>
                )
              })}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, index) => (
              <tr key={`${row[rowKey]}:${index}`}>
                {columns.map(({ field }) => (
                  <td
                    key={field}
                    className={
                      typeof row[field] === "number" ? "numeric" : undefined
                    }
                  >
                    {row[field] == null ? "—" : String(row[field])}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        {!rows.length && (
          <p className="table-empty">No districts match these filters.</p>
        )}
      </div>
    </div>
  )
}

export { DataTable }
