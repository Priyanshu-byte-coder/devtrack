import {
  Children,
  Fragment,
  cloneElement,
  isValidElement,
  type ReactElement,
  type ReactNode,
} from "react";

export interface GuideHeading {
  id: string;
  text: string;
}

const textOf = (node: ReactNode): string =>
  Children.toArray(node)
    .map((child) =>
      isValidElement<{ children?: ReactNode }>(child)
        ? textOf(child.props.children)
        : String(child)
    )
    .join("");

/** Gives a guide's h2s an id each, and lists them for its contents. */
export function withHeadingIds(body: ReactNode): {
  body: ReactNode;
  headings: GuideHeading[];
} {
  const headings: GuideHeading[] = [];
  if (!isValidElement<{ children?: ReactNode }>(body) || body.type !== Fragment)
    return { body, headings };
  const linked = Children.map(body.props.children, (child) => {
    if (!isValidElement(child) || child.type !== "h2") return child;
    const heading = child as ReactElement<{ id?: string; children: ReactNode }>;
    const text = textOf(heading.props.children);
    const id = text
      .toLowerCase()
      .replace(/['’]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");
    headings.push({ id, text });
    return cloneElement(heading, { id });
  });
  return { body: linked, headings };
}
