import type { ReactNode } from "react";
import Breadcrumbs from "@/components/seo/Breadcrumbs";
import { JsonLd, collectionPageJsonLd } from "@/lib/seo/json-ld";
import "./top.css";

/**
 * All languages or all countries, filling one screen. This is where the
 * buttons on /top lead, and where Bit waits beside the heading (BitGuide).
 */
export default function PickScreen({
  title,
  crumb,
  path,
  description,
  items,
  children,
}: {
  title: string;
  /** Short name for the breadcrumb, e.g. "Languages". */
  crumb: string;
  /** Page path, e.g. "/top/languages". */
  path: string;
  description: string;
  /** The lists on the wall, for search engines. */
  items: Array<{ name: string; path: string }>;
  /** The wall. */
  children: ReactNode;
}) {
  return (
    <div className="tp-screen tp-pick">
      <JsonLd
        data={collectionPageJsonLd({
          name: `Most followed GitHub developers: ${crumb.toLowerCase()}`,
          description,
          path,
          items,
        })}
      />
      <header className="tp-pick__head">
        <h1>{title}</h1>
        <Breadcrumbs
          items={[
            { name: "Most followed", path: "/top" },
            { name: crumb, path },
          ]}
        />
      </header>
      {children}
    </div>
  );
}
