import type { Ref } from "react";
import { useKeepInViewport } from "@/hooks/useKeepInViewport";

/**
 * The "Custom…" chip of a chart's range picker and the small form it opens.
 * The chart keeps the dates, checks them and closes the form.
 */
export default function CustomRange({
  open,
  onToggle,
  boxRef,
  chip,
  chipLabel,
  active,
  title,
  from,
  to,
  max,
  onFrom,
  onTo,
  error,
  onApply,
  onClear,
  labels,
}: {
  open: boolean;
  onToggle: () => void;
  /** Around the chip and the form, to notice clicks outside them. */
  boxRef: Ref<HTMLDivElement>;
  chip: string;
  chipLabel: string;
  /** True while the chart shows the custom range. */
  active: boolean;
  title: string;
  from: string;
  to: string;
  /** The last day that can be picked. */
  max: string;
  onFrom: (day: string) => void;
  onTo: (day: string) => void;
  error: string | null;
  onApply: () => void;
  onClear?: () => void;
  labels: { start: string; end: string; apply: string; clear?: string };
}) {
  const formRef = useKeepInViewport<HTMLDivElement>(open);

  return (
    <div className="relative" ref={boxRef}>
      <button
        type="button"
        onClick={onToggle}
        aria-label={chipLabel}
        aria-expanded={open}
        data-on={active || undefined}
        className="nd-line nd-chip"
      >
        {chip}
      </button>

      {open && (
        <div
          ref={formRef}
          className="nd-panel dash-popover ![--line:var(--c-cyan)]"
        >
          <p className="nd-h3">{title}</p>
          <label>
            {labels.start}
            <span className="nd-field">
              <input
                type="date"
                value={from}
                max={max}
                onChange={(e) => {
                  onFrom(e.target.value);
                  if (!to) onTo(max);
                }}
              />
            </span>
          </label>
          <label>
            {labels.end}
            <span className="nd-field">
              <input
                type="date"
                value={to}
                max={max}
                onChange={(e) => onTo(e.target.value)}
              />
            </span>
          </label>
          {error && (
            <p role="alert" className="text-[var(--destructive)]">
              {error}
            </p>
          )}
          <div className="nd-row">
            <button type="button" onClick={onApply} className="nd-btn">
              {labels.apply}
            </button>
            {onClear && (
              <button
                type="button"
                onClick={onClear}
                className="nd-btn nd-btn-alt"
              >
                {labels.clear}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
