"use client";

import { useState, type ReactNode } from "react";
import Link from "@/components/Link";

export type Cell = string | number | { text: string; href: string };

/** A graph, with the same numbers as a table one click away. */
export default function ChartPanel({
  title,
  note,
  columns,
  rows,
  children,
}: {
  title: string;
  note?: ReactNode;
  columns: string[];
  rows: Cell[][];
  children: ReactNode;
}) {
  const [table, setTable] = useState(false);
  return (
    <section className="adm-panel">
      <div className="adm-panel__head">
        <div>
          <h2>{title}</h2>
          {note && <p className="adm-note">{note}</p>}
        </div>
        <button
          type="button"
          className="adm-link"
          aria-label={`${table ? "Show graph" : "Show table"}: ${title}`}
          onClick={() => setTable(!table)}
        >
          {table ? "Show graph" : "Show table"}
        </button>
      </div>
      {table ? (
        // Focusable, so the arrow keys scroll it.
        <div
          className="adm-scroll adm-scroll--chart"
          tabIndex={0}
          role="region"
          aria-label={title}
        >
          <table className="adm-table">
            <caption className="sr-only">{title}</caption>
            <thead>
              <tr>
                {columns.map((column, i) => (
                  <th key={column} scope="col" data-number={i > 0 || undefined}>
                    {column}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((cells, row) => (
                <tr key={row}>
                  {cells.map((cell, i) => (
                    <td key={columns[i]} data-number={i > 0 || undefined}>
                      {typeof cell === "object" ? (
                        <Link className="adm-link" href={cell.href}>
                          {cell.text}
                        </Link>
                      ) : (
                        cell.toLocaleString("en")
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        children
      )}
    </section>
  );
}
