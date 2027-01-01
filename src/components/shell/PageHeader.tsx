import type { ReactNode } from "react";

/**
 * The top of a dashboard page: its name, huge, in its section's colour, with
 * the page's buttons beside it. A page with a 3D object uses PageHero instead.
 */
export default function PageHeader({
  title,
  description,
  actions,
  as: Heading = "h1",
}: {
  title: string;
  /** Only for facts, such as when the data was updated. Not a slogan. */
  description?: ReactNode;
  actions?: ReactNode;
  /**
   * "p" for loading skeletons. A streamed page sends its fallback and the
   * real page in the same HTML, so a skeleton h1 is a second h1 to crawlers.
   */
  as?: "h1" | "p";
}) {
  return (
    <div className="dash-header">
      <div className="min-w-0">
        <Heading className="nd-h1">{title}</Heading>
        {description && <p className="nd-note mt-4">{description}</p>}
      </div>
      {actions && <div className="nd-row">{actions}</div>}
    </div>
  );
}

/** Heading of a group of widgets. */
export function SectionTitle({ children }: { children: ReactNode }) {
  return <h2 className="nd-h2 dash-section-title">{children}</h2>;
}
