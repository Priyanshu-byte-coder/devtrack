import type { ReactNode } from "react";
import FullBleedAppShell from "@/components/shell/FullBleedAppShell";
import { cityFonts } from "./fonts";
import css from "./city.module.css";

/** Layout for a page in the city: a hero to the edges, then its content. */
export default function CityShell({ children }: { children: ReactNode }) {
  return (
    <FullBleedAppShell>
      <div className={`${css.city} ${css.shell} ${cityFonts}`}>{children}</div>
    </FullBleedAppShell>
  );
}
