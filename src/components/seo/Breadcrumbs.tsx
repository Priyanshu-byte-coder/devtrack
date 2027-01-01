import Link from "@/components/Link";
import { JsonLd, breadcrumbJsonLd } from "@/lib/seo/json-ld";

export interface Crumb {
  name: string;
  /** Site path, e.g. "/guides". */
  path: string;
}

/**
 * The visible "DevTrack / Guides / Title" trail and its BreadcrumbList
 * JSON-LD, built from one list so the two can't drift. Google shows the
 * trail in results in place of the raw URL. The home crumb is added here;
 * the last crumb is the current page and isn't a link.
 */
export default function Breadcrumbs({
  items,
  className = "",
}: {
  items: Crumb[];
  className?: string;
}) {
  const trail: Crumb[] = [{ name: "DevTrack", path: "/" }, ...items];
  return (
    <>
      <JsonLd data={breadcrumbJsonLd(trail)} />
      <nav
        aria-label="Breadcrumb"
        className={`text-base text-[var(--muted-foreground)] ${className}`}
      >
        <ol className="flex min-w-0 flex-wrap items-center gap-x-2">
          {trail.map((crumb, i) => {
            const current = i === trail.length - 1;
            return (
              <li
                key={crumb.path}
                className="flex min-w-0 items-center gap-x-2"
              >
                {i > 0 && <span aria-hidden="true">/</span>}
                {current ? (
                  <span
                    aria-current="page"
                    className="py-2.5 text-[var(--accent-ink)]"
                  >
                    {crumb.name}
                  </span>
                ) : (
                  <Link
                    href={crumb.path}
                    className="nd-link inline-block py-2.5"
                  >
                    {crumb.name}
                  </Link>
                )}
              </li>
            );
          })}
        </ol>
      </nav>
    </>
  );
}
