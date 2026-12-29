import type { ReactNode } from "react";
import Link from "@/components/Link";
import city from "@/components/city/city.module.css";
import css from "./top.module.css";

export interface BoardLink {
  href: string;
  label: string;
  icon: ReactNode;
}

/** A titled group of links to language or country lists. */
export default function Boards({
  id,
  heading,
  links,
}: {
  id: string;
  heading: string;
  links: BoardLink[];
}) {
  return (
    <section aria-labelledby={id} className={css.section}>
      <h2 id={id} className={city.heading}>
        {heading}
      </h2>
      <ul className={css.links}>
        {links.map((link) => (
          <li key={link.href}>
            <Link href={link.href} className={css.link}>
              {link.icon}
              {link.label}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
