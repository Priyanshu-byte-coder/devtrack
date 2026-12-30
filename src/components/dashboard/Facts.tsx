import type { ReactNode } from "react";

export interface Fact {
  label: string;
  value: ReactNode;
  /** A short line under the label. */
  note?: ReactNode;
  color?: string;
  /** Explains the fact on hover and to screen readers. */
  hint?: string;
  valueLabel?: string;
}

/** Values that may be words, in a row of columns with a label under each. */
export default function Facts({ facts }: { facts: Fact[] }) {
  return (
    <ul className="dash-facts">
      {facts.map(({ label, value, note, color, hint, valueLabel }) => (
        <li key={label} title={hint} aria-label={hint}>
          <b style={{ color }} aria-label={valueLabel}>
            {value}
          </b>
          <strong>{label}</strong>
          {note && <span>{note}</span>}
        </li>
      ))}
    </ul>
  );
}
