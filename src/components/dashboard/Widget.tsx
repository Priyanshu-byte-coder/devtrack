import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * The frame of every dashboard widget: a bar of solid colour, a big heading
 * with the widget's controls beside it, and the content straight on the page.
 * No box, so widgets can sit side by side or fill the row.
 */
export default function Widget({
  title,
  tone,
  controls,
  as: Heading = "h2",
  id,
  headingId,
  busy,
  className,
  children,
}: {
  title: ReactNode;
  /** The widget's colour, such as "var(--c-cyan)". */
  tone?: string;
  /** Buttons, tabs or selects that belong to the whole widget. */
  controls?: ReactNode;
  as?: "h2" | "h3";
  id?: string;
  headingId?: string;
  busy?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section
      id={id}
      aria-labelledby={headingId}
      aria-busy={busy || undefined}
      className={cn("dash-widget", className)}
      style={tone ? { ["--tone" as string]: tone } : undefined}
    >
      <div className="dash-widget__head">
        <Heading id={headingId} className="nd-h3">
          {title}
        </Heading>
        {controls && <div className="nd-row">{controls}</div>}
      </div>
      {children}
    </section>
  );
}

/** What a widget shows when it's empty or couldn't load. */
export function WidgetMessage({
  error = false,
  action,
  children,
}: {
  error?: boolean;
  /** A retry or "get started" button. */
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="dash-message" data-error={error || undefined}>
      <div>{children}</div>
      {action}
    </div>
  );
}
