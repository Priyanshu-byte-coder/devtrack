"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import Link from "@/components/Link";
import { compareHref, MAX_BULK, MAX_COMPARE } from "@/lib/admin/filters";
import ModerateButton from "./ModerateButton";

const BOXES = "input[data-player]";

interface Selected {
  id: string;
  login: string;
  hidden: boolean;
}

/** The box that selects a row. `BulkSelect` around the list reads it. */
export function SelectPlayer({ id, login, hidden }: Selected) {
  return (
    <label className="adm-select">
      <input
        type="checkbox"
        value={id}
        data-player={login}
        data-hidden={hidden || undefined}
        aria-label={`Select ${login}`}
      />
    </label>
  );
}

/**
 * Lets the players in `children` be selected, and shows what can be done with
 * them. `page` names the rows on screen and their state: the selection follows it.
 */
export default function BulkSelect({
  page,
  children,
}: {
  page: string;
  children: ReactNode;
}) {
  const list = useRef<HTMLDivElement>(null);
  const [selected, setSelected] = useState<Selected[]>([]);

  const boxes = () => [
    ...(list.current?.querySelectorAll<HTMLInputElement>(BOXES) ?? []),
  ];
  const read = () =>
    setSelected(
      boxes()
        .filter((box) => box.checked)
        .map((box) => ({
          id: box.value,
          login: box.dataset.player!,
          hidden: "hidden" in box.dataset,
        }))
    );
  const setAll = (checked: boolean) => {
    for (const box of boxes()) box.checked = checked;
    read();
  };

  // Rows that left the screen took their boxes with them.
  useEffect(read, [page]);

  const count = selected.length;
  const hidden = selected.filter((player) => player.hidden);
  const shown = selected.filter((player) => !player.hidden);
  return (
    <div ref={list} onChange={read} className="adm-bulk">
      {children}
      {count > 0 && (
        <div className="adm-bulk__bar" role="region" aria-label="Selection">
          <b role="status">{count} selected</b>
          {shown.length > 0 && shown.length <= MAX_BULK && (
            <ModerateButton
              action="hide"
              players={shown}
              onDone={() => setAll(false)}
            />
          )}
          {hidden.length > 0 && hidden.length <= MAX_BULK && (
            <ModerateButton
              action="restore"
              players={hidden}
              onDone={() => setAll(false)}
            />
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
