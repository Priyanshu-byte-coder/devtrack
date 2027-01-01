import type { CSSProperties, ReactNode } from "react";
import Link from "@/components/Link";
import GuideIcon from "@/components/guides/GuideIcon";
import { guideLook } from "@/components/guides/looks";
import type { Guide } from "@/content/guides";
import "./guides.css";

/** A guide as a chapter: a full-width row that fills with its own colour. */
export default function GuideRow({
  guide,
  chapter,
  next,
  children,
}: {
  guide: Guide;
  /** Its place in the list, from 1. */
  chapter: number;
  /** The one to read next: lit from the start. */
  next?: boolean;
  children?: ReactNode;
}) {
  return (
    <li
      className="gd-row"
      data-next={next || undefined}
      style={{ "--c": guideLook(guide.slug).color } as CSSProperties}
    >
      <span className="gd-row__num" aria-hidden="true">
        {String(chapter).padStart(2, "0")}
      </span>
      <GuideIcon slug={guide.slug} />
      <div>
        {next && <p className="gd-row__next">Next guide</p>}
        <Link href={`/guides/${guide.slug}`}>{guide.title}</Link>
        {children}
      </div>
    </li>
  );
}
