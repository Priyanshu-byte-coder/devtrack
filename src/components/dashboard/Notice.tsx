import type { ReactNode } from "react";

/**
 * A wide strip of solid colour across the page, for the one thing someone
 * should see first. Give it buttons with `nd-btn` or `nd-btn-alt`.
 */
export default function Notice({
  title,
  tone = "var(--c-gold)",
  label,
  role,
  actions,
  children,
}: {
  title: string;
  /** The strip's colour. */
  tone?: string;
  /** Makes the strip a named region. */
  label?: string;
  role?: "status";
  actions?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <section
      aria-label={label}
      role={role}
      className="dash-notice nd-bleed"
      style={{ background: tone }}
    >
      <div>
        <p className="nd-title">{title}</p>
        {children}
      </div>
      {actions && <div className="nd-row">{actions}</div>}
    </section>
  );
}
