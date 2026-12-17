import type { ReactNode } from 'react'

export interface DataTableColumn<Row> {
  key: string
  header: string
  cell: (row: Row) => ReactNode
  className?: string
}

interface DataTableProps<Row> {
  caption: string
  columns: DataTableColumn<Row>[]
  rows: Row[]
  getRowKey: (row: Row) => string
  emptyMessage?: string
}

export function DataTable<Row>({
  caption,
  columns,
  rows,
  getRowKey,
  emptyMessage = 'There are no items to display.',
}: DataTableProps<Row>) {
  return (
    <div className="border-line overflow-hidden rounded-2xl border">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[36rem] border-collapse text-left text-sm">
          <caption className="sr-only">{caption}</caption>
          <thead className="bg-panel-raised text-muted text-[0.68rem] font-semibold tracking-[0.14em] uppercase">
            <tr>
              {columns.map((column) => (
                <th
                  className={`px-4 py-3.5 ${column.className ?? ''}`}
                  key={column.key}
                  scope="col"
                >
                  {column.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-line bg-panel divide-y">
            {rows.length ? (
              rows.map((row) => (
                <tr
                  className="hover:bg-panel-soft/45 transition-colors"
                  key={getRowKey(row)}
                >
                  {columns.map((column) => (
                    <td
                      className={`text-mist px-4 py-4 ${column.className ?? ''}`}
                      key={column.key}
                    >
                      {column.cell(row)}
                    </td>
                  ))}
                </tr>
              ))
            ) : (
              <tr>
                <td className="text-muted px-4 py-8 text-center" colSpan={columns.length}>
                  {emptyMessage}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  )
}
