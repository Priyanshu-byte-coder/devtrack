import type { InputHTMLAttributes, ReactNode } from "react";
import { cn } from "@/lib/utils";

type InputProps = Omit<InputHTMLAttributes<HTMLInputElement>, "type">;

/** An on/off switch. Give it an aria-label; children are the text beside it. */
export function Toggle({ children, ...input }: InputProps) {
  return (
    <label className="set-toggle">
      {children}
      <input type="checkbox" className="sr-only" {...input} />
      <div aria-hidden="true" />
    </label>
  );
}

/** A checkbox with a name and what it does. */
export function CheckRow({
  label,
  note,
  ...input
}: InputProps & { label: string; note?: string }) {
  return (
    <label className="set-check">
      <input type="checkbox" aria-label={label} {...input} />
      <span>
        <b>{label}</b>
        {note && <span className="nd-note block">{note}</span>}
      </span>
    </label>
  );
}

/** A label over a text field, select or textarea. */
export function Field({
  label,
  htmlFor,
  hint,
  className,
  children,
}: {
  label: ReactNode;
  htmlFor: string;
  hint?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={cn("set-field", className)}>
      <label htmlFor={htmlFor}>{label}</label>
      <div className="nd-field">{children}</div>
      {hint && <p className="nd-note">{hint}</p>}
    </div>
  );
}

/** One setting on its own line: what it is on the left, its control right. */
export function SettingRow({
  title,
  note,
  children,
}: {
  title: ReactNode;
  note?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="set-row">
      <div>
        {title}
        {note && <p className="nd-note mt-2">{note}</p>}
      </div>
      {children}
    </div>
  );
}
