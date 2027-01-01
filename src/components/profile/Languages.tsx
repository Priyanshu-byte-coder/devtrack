import type { CSSProperties } from "react";
import type { PublicLanguage } from "@/lib/public-profile-data";

/** Bright enough for dark text, one per place in the list. */
const COLORS = ["cyan", "gold", "purple", "green", "orange", "blue"];

/** Every language on one bar, as long as its share. */
export default function Languages({
  languages,
}: {
  languages: PublicLanguage[];
}) {
  return (
    <ul className="pf-languages">
      {languages.map((language, i) => (
        <li
          key={language.name}
          style={
            {
              "--share": Math.max(language.percentage, 1),
              "--c": `var(--c-${COLORS[i % COLORS.length]})`,
            } as CSSProperties
          }
        >
          <b>{language.name}</b>
          <span>{language.percentage}%</span>
        </li>
      ))}
    </ul>
  );
}
