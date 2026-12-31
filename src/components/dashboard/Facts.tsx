import type { ReactNode } from "react";

export interface Fact {
  label: string;
  value: ReactNode;
  /** A short line under the label. */
  note?: ReactNode;
  color?: string;
  valueLabel?: string;
}

/** Values that may be words, in a row of columns with a label under each. */
export default function Facts({ facts }: { facts: Fact[] }) {
  return (
    <ul className="dash-facts">
      {facts.map(({ label, value, note, color, valueLabel }) => (
        <li key={label}>
          <b
            style={color ? { ["--fact" as string]: color } : undefined}
            aria-label={valueLabel}
          >
            {value}
          </b>
          <strong>{label}</strong>
          {note && <span>{note}</span>}
        </li>
      ))}
    </ul>
  );
}
