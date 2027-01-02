"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import Link from "@/components/Link";
import { compareHref, MAX_BULK, MAX_COMPARE } from "@/lib/admin/filters";
import ModerateButton from "./ModerateButton";

const BOXES = "input[data-player]";

/** The box that selects a row. `BulkSelect` around the list reads it. */
export function SelectPlayer({ id, login }: { id: string; login: string }) {
  return (
    <label className="adm-select">
      <input
        type="checkbox"
        value={id}
        data-player={login}
        aria-label={`Select ${login}`}
      />
    </label>
  );
}

/**
 * Lets the players in `children` be selected, and shows what can be done with
 * them. `page` names the rows on screen: the selection follows it.
 */
export default function BulkSelect({
  page,
  children,
}: {
  page: string;
  children: ReactNode;
}) {
  const list = useRef<HTMLDivElement>(null);
  const [selected, setSelected] = useState<{ id: string; login: string }[]>([]);

  const boxes = () => [
    ...(list.current?.querySelectorAll<HTMLInputElement>(BOXES) ?? []),
  ];
  const read = () =>
    setSelected(
      boxes()
        .filter((box) => box.checked)
        .map((box) => ({ id: box.value, login: box.dataset.player! }))
    );
  const setAll = (checked: boolean) => {
    for (const box of boxes()) box.checked = checked;
    read();
  };

  // Rows that left the screen took their boxes with them.
  useEffect(read, [page]);

  const count = selected.length;
  return (
    <div ref={list} onChange={read} className="adm-bulk">
      {children}
      {count > 0 && (
        <div className="adm-bulk__bar" role="region" aria-label="Selection">
          <b role="status">{count} selected</b>
          {count <= MAX_BULK && (
            <>
              <ModerateButton
                action="hide"
                players={selected}
                onDone={() => setAll(false)}
              />
              <ModerateButton
                action="restore"
                players={selected}
                onDone={() => setAll(false)}
              />
            </>
          )}
          {count >= 2 && count <= MAX_COMPARE && (
            <Link
              className="adm-btn"
              href={compareHref(selected.map(({ id }) => id))}
            >
              Compare
            </Link>
          )}
          <button
            type="button"
            className="adm-btn"
            onClick={() => setAll(true)}
          >
            Select page
          </button>
          <button
            type="button"
            className="adm-btn"
            onClick={() => setAll(false)}
          >
            Clear
          </button>
        </div>
      )}
    </div>
  );
}
