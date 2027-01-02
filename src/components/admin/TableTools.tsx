"use client";

import { Bookmark, Columns3 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import {
  COLUMNS,
  DEFAULT_COLUMNS,
  playersHref,
  type Column,
  type PlayerFilters,
} from "@/lib/admin/filters";
import { send } from "./api";
import { COLUMN_LABEL } from "./columns";
import Popover from "./Popover";
import { useFilters } from "./use-filters";

export function ColumnPicker({ filters }: { filters: PlayerFilters }) {
  const { shown, go } = useFilters(filters, playersHref);
  const columns: readonly Column[] = shown.columns ?? DEFAULT_COLUMNS;
  return (
    <Popover
      className="adm-pop--list adm-pop--end"
      label={
        <>
          <Columns3 aria-hidden="true" />
          Columns
        </>
      }
    >
      <fieldset>
        <legend className="sr-only">Columns shown</legend>
        {COLUMNS.map((column) => {
          const on = columns.includes(column);
          return (
            <label key={column} className="adm-option">
              <input
                type="checkbox"
                checked={on}
                // No columns at all means the default ones.
                disabled={on && columns.length === 1}
                onChange={() =>
                  go({
                    columns: COLUMNS.filter((other) =>
                      other === column ? !on : columns.includes(other)
                    ),
                  })
                }
              />
              <span>{COLUMN_LABEL[column]}</span>
            </label>
          );
        })}
      </fieldset>
    </Popover>
  );
}

/** Saves the filters and columns on screen for every admin. */
export function SaveView({ query }: { query: string }) {
  const router = useRouter();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <Popover
      className="adm-pop--end"
      label={
        <>
          <Bookmark aria-hidden="true" />
          Save view
        </>
      }
    >
      {(close) => (
        <form
          className="adm-save"
          onSubmit={async (event) => {
            event.preventDefault();
            const form = event.currentTarget;
            const name = new FormData(form).get("name");
            setSaving(true);
            const failed = await send("/api/admin/views", "POST", {
              name,
              query,
            });
            setSaving(false);
            setError(failed);
            if (failed) return;
            form.reset();
            close();
            toast.success("View saved for all admins");
            router.refresh();
          }}
        >
          <label>
            Name, for all admins to see
            <input className="adm-input" name="name" required maxLength={40} />
          </label>
          {error && (
            <p role="alert" className="adm-error">
              {error}
            </p>
          )}
          <button
            type="submit"
            className="adm-btn"
            data-primary
            disabled={saving}
          >
            {saving ? "Saving" : "Save view"}
          </button>
        </form>
      )}
    </Popover>
  );
}

export function DeleteView({ id, name }: { id: string; name: string }) {
  const router = useRouter();
  const [deleting, setDeleting] = useState(false);
  return (
    <button
      type="button"
      className="adm-link"
      disabled={deleting}
      onClick={async () => {
        setDeleting(true);
        const failed = await send(`/api/admin/views/${id}`, "DELETE");
        setDeleting(false);
        if (failed) toast.error(failed);
        else toast.success(`View "${name}" deleted`);
        router.refresh();
      }}
    >
      Delete this view
    </button>
  );
}
