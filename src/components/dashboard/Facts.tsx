import type { ReactNode } from "react";
import { InfoTip } from "@/components/ui/info-tip";

export interface FactTooltip {
  /** Accessible name for the info button, e.g. "About Merge rate". */
  label: string;
  /** Optional heading rendered inside the tooltip panel. */
  title?: string;
  /** Explanation text (phrasing content). */
  body: ReactNode;
}

export interface Fact {
  label: string;
  value: ReactNode;
  /** A short line under the label. */
  note?: ReactNode;
  color?: string;
  valueLabel?: string;
  /** Optional interactive tooltip shown beside the label. */
  tooltip?: FactTooltip;
}

/** Values that may be words, in a row of columns with a label under each. */
export default function Facts({ facts }: { facts: Fact[] }) {
  return (
    <ul className="dash-facts">
      {facts.map(({ label, value, note, color, valueLabel, tooltip }) => (
        <li key={label}>
          <b
            style={color ? { ["--fact" as string]: color } : undefined}
            aria-label={valueLabel}
          >
            {value}
          </b>
          {tooltip ? (
            <span className="dash-facts__label">
              <strong>{label}</strong>
              <InfoTip label={tooltip.label}>
                {tooltip.title && (
                  <span className="info-tip__title">{tooltip.title}</span>
                )}
                <span>{tooltip.body}</span>
              </InfoTip>
            </span>
          ) : (
            <strong>{label}</strong>
          )}
          {note && <span>{note}</span>}
        </li>
      ))}
    </ul>
  );
}
