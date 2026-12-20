import type * as View from "effect/ui/View"
import type * as Html from "effect/ui/html/Html"
import {
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableHeader,
  TableRow,
} from "#ui/table"

interface Column<Msg, Row> {
  readonly key: string
  readonly heading: string
  readonly rowHeader?: boolean
  readonly cell: (row: Row) => View.Input<Msg, never>
}

export function organizationTable<Msg, Row>(
  h: Html.H<Msg>,
  options: {
    readonly label: string
    readonly rows: ReadonlyArray<Row>
    readonly rowKey: (row: Row) => string
    readonly columns: readonly [Column<Msg, Row>, ...ReadonlyArray<Column<Msg, Row>>]
    readonly density: "compact"
    readonly empty: string
  },
) {
  const { label, rows, rowKey, columns } = options
  return TableContainer(h, { class: "min-w-0" }).children(
    Table(h, { size: "sm" })
      .attr("aria-label", label)
      .children(
        TableHeader(h).children(
          TableRow(h).children(
            columns.map(({ key, heading }) =>
              TableHead(h).key(key).attr("scope", "col").children(heading),
            ),
          ),
        ),
        TableBody(h).children(
          rows.map((row) =>
            TableRow(h)
              .key(rowKey(row))
              .children(
                columns.map(({ key, rowHeader, cell }) =>
                  rowHeader
                    ? TableHead(h, { class: "text-foreground whitespace-normal wrap-anywhere" })
                        .key(key)
                        .attr("scope", "row")
                        .children(cell(row))
                    : TableCell(h, { class: "whitespace-normal" }).key(key).children(cell(row)),
                ),
              ),
          ),
        ),
      ),
  )
}
