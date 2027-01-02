"use client";

import { Bookmark, Columns3 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import {
  COLUMN_LABEL,
  COLUMNS,
  DEFAULT_COLUMNS,
  playersQuery,
  type Column,
} from "@/lib/admin/filters";
import ActionDialog from "./ActionDialog";
import { callAdmin, type Failure } from "./api";
import FailureText from "./FailureText";
import { usePlayerFilters } from "./PlayerFilterState";
import Popover from "./Popover";

export function ColumnPicker() {
  const { wanted, go } = usePlayerFilters();
  const columns: readonly Column[] = wanted.columns ?? DEFAULT_COLUMNS;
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
export function SaveView() {
  const { wanted } = usePlayerFilters();
  const router = useRouter();
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState<Failure | null>(null);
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
            const result = await callAdmin("/api/admin/views", "POST", {
              name,
              query: playersQuery({ ...wanted, page: 1 }),
            });
            setSaving(false);
            setFailure(result.ok ? null : result);
            if (!result.ok) return;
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
          <FailureText failure={failure} />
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

/** Asks first: the filters of a deleted view can't be brought back. */
export const DeleteView = ({ id, name }: { id: string; name: string }) => (
  <ActionDialog
    label="Delete this view"
    name={`Delete this view: ${name}`}
    danger
    title={`Delete the view “${name}”?`}
    effects={[
      "It goes away for every admin.",
      "This can't be undone. The players in it don't change.",
    ]}
    submit="Delete view"
    send={() => callAdmin(`/api/admin/views/${id}`, "DELETE")}
    done={() => "View deleted"}
  />
);
