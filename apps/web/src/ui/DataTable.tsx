import type { Key, ReactNode } from 'react';
import './table.css';

export interface Column<Row> {
  key: string;
  header: string;
  /** Keep the header for screen readers only (e.g. the button column). */
  headerHidden?: boolean;
  cell: (row: Row, index: number) => ReactNode;
  align?: 'left' | 'right';
  /** Any CSS width; the column without one takes the rest. */
  width?: string;
  /** Leave this column out below 768 px. */
  hideOnPhone?: boolean;
  /** Second line of the cell, below 768 px only: the place for what hidden columns said. */
  phoneNote?: (row: Row, index: number) => ReactNode;
  /** This cell names the row. */
  rowHeader?: boolean;
}

export interface DataTableProps<Row> {
  /** Read by screen readers. */
  caption: string;
  columns: readonly Column<Row>[];
  rows: readonly Row[];
  rowKey: (row: Row, index: number) => Key;
  /** Marks a row, e.g. the player's own answer. */
  highlight?: (row: Row) => boolean;
  dense?: boolean;
  /** Shown in one full-width cell when there are no rows. */
  empty?: ReactNode;
  footer?: ReactNode;
}

/** A real <table>, ruled like a drawing schedule. */
export function DataTable<Row>({
  caption,
  columns,
  rows,
  rowKey,
  highlight,
  dense = false,
  empty,
  footer,
}: DataTableProps<Row>) {
  const cls = (c: Column<Row>) =>
    `${c.align === 'right' ? 'q-table__right' : ''} ${c.hideOnPhone ? 'only-wide' : ''}`.trim() || undefined;
  return (
    <table className="q-table" data-dense={dense || undefined}>
      <caption className="visually-hidden">{caption}</caption>
      <thead>
        <tr>
          {columns.map((c) => (
            <th key={c.key} scope="col" className={cls(c)} style={{ width: c.width }}>
              {c.headerHidden ? <span className="visually-hidden">{c.header}</span> : c.header}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.length === 0 && empty ? (
          <tr>
            <td colSpan={columns.length} className="q-table__empty">
              {empty}
            </td>
          </tr>
        ) : null}
        {rows.map((row, i) => (
          <tr key={rowKey(row, i)} data-highlight={highlight?.(row) || undefined}>
            {columns.map((c) => {
              const note = c.phoneNote?.(row, i);
              const content = (
                <>
                  {c.cell(row, i)}
                  {note ? <div className="q-table__note only-phone">{note}</div> : null}
                </>
              );
              return c.rowHeader ? (
                <th key={c.key} scope="row" className={cls(c)}>
                  {content}
                </th>
              ) : (
                <td key={c.key} className={cls(c)}>
                  {content}
                </td>
              );
            })}
          </tr>
        ))}
      </tbody>
      {footer ? (
        <tfoot>
          <tr>
            <td colSpan={columns.length}>{footer}</td>
          </tr>
        </tfoot>
      ) : null}
    </table>
  );
}
