import type { CSSProperties } from "react";

/** Text on one line, as large as its box and the font size allow. */
export default function FitText({ children }: { children: string }) {
  return (
    <span
      className="cmp-fit"
      style={{ "--len": children.length } as CSSProperties}
    >
      <span>{children}</span>
    </span>
  );
}
