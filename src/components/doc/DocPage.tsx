import type { CSSProperties, ReactNode } from "react";
import SectionMenu from "./SectionMenu";
import "./doc.css";

export interface DocSection {
  title: string;
  /** Text (a blank line starts a new paragraph), or markup for links. */
  body: ReactNode;
}

const slug = (title: string) =>
  title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^[0-9-]+|-$/g, "");

interface FrameProps {
  title: string;
  intro?: ReactNode;
  color: string;
  /** A pixel picture: "#" is ink, "o" is white. */
  art: string[];
}

/** The band in the page's own colour, with a picture. Put a `.doc-body` in it. */
export function DocFrame({
  title,
  intro,
  color,
  art,
  children,
}: FrameProps & { children: ReactNode }) {
  return (
    <main className="nd-frame doc" style={{ "--line": color } as CSSProperties}>
      <header className="doc-band nd-bleed">
        <div>
          <h1 className="nd-h1">{title}</h1>
          {intro && <p>{intro}</p>}
        </div>
        <svg
          viewBox={`0 0 ${art[0].length} ${art.length}`}
          shapeRendering="crispEdges"
          aria-hidden="true"
        >
          {art.flatMap((row, y) =>
            [...row].map((pixel, x) =>
              pixel === "." ? null : (
                <rect
                  key={`${x}-${y}`}
                  x={x}
                  y={y}
                  width="1.02"
                  height="1.02"
                  fill={pixel === "#" ? "#05060c" : "#f6f7ff"}
                />
              )
            )
          )}
        </svg>
      </header>

      {children}
    </main>
  );
}

/**
 * A page to read: the band, a menu that follows along, and large text. For
 * the rules and the legal pages.
 */
export default function DocPage({
  sections,
  ...frame
}: FrameProps & { sections: DocSection[] }) {
  const items = sections.map((section) => ({
    ...section,
    id: slug(section.title),
  }));

  return (
    <DocFrame {...frame}>
      <div className="doc-body">
        <SectionMenu items={items.map(({ id, title }) => ({ id, title }))} />
        <div>
          {items.map(({ id, title, body }) => (
            <section key={id} id={id}>
              <h2>{title}</h2>
              {typeof body === "string" ? (
                body.split("\n\n").map((part) => <p key={part}>{part}</p>)
              ) : (
                <p>{body}</p>
              )}
            </section>
          ))}
        </div>
      </div>
    </DocFrame>
  );
}
