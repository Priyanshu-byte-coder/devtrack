import type { ReactNode } from "react";

/** Title row shared by every dashboard tab. */
export default function PageHeader({
  title,
  description,
  actions,
  as: Heading = "h1",
}: {
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
  /**
   * "p" for loading skeletons. A streamed page sends its fallback and the
   * real page in the same HTML, so a skeleton h1 is a second h1 to crawlers.
   */
  as?: "h1" | "p";
}) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        <Heading className="font-pixel text-2xl uppercase leading-none text-[var(--foreground)] sm:text-3xl">
          {title}
        </Heading>
        {description && (
          <p className="mt-2 text-sm text-[var(--muted-foreground)]">
            {description}
          </p>
        )}
      </div>
      {actions && (
        <div className="flex flex-wrap items-center gap-2">{actions}</div>
      )}
    </div>
  );
}

/** Section heading inside a tab, used to group related widgets. */
export function SectionTitle({ children }: { children: ReactNode }) {
  return (
    <h2 className="mb-3 mt-8 font-pixel text-[11px] uppercase tracking-[0.16em] text-[var(--muted-foreground)] first:mt-0">
      {children}
    </h2>
  );
}
