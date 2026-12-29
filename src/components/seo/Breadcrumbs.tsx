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
  listClass,
}: {
  items: Crumb[];
  className?: string;
  /** Night pages style the list themselves, without the pixel look. */
  listClass?: string;
}) {
  const trail: Crumb[] = [{ name: "DevTrack", path: "/" }, ...items];
  return (
    <>
      <JsonLd data={breadcrumbJsonLd(trail)} />
      <nav
        aria-label="Breadcrumb"
        className={
          listClass
            ? className
            : `font-pixel text-[10px] uppercase tracking-[0.14em] text-[var(--muted-foreground)] ${className}`
        }
      >
        <ol
          className={
            listClass ?? "flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1"
          }
        >
          {trail.map((crumb, i) => {
            const current = i === trail.length - 1;
            return (
              <li
                key={crumb.path}
                className="flex min-w-0 items-center gap-x-1.5"
              >
                {i > 0 && <span aria-hidden="true">/</span>}
                {current ? (
                  <span
                    aria-current="page"
                    className={
                      listClass
                        ? undefined
                        : "max-w-[28ch] truncate text-[var(--accent)]"
                    }
                  >
                    {crumb.name}
                  </span>
                ) : (
                  <Link
                    href={crumb.path}
                    className={
                      listClass ? undefined : "hover:text-[var(--accent)]"
                    }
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
