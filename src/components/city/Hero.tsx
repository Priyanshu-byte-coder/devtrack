import type { ReactNode } from "react";
import css from "./city.module.css";

/** A page's yellow sky: its heading, and a `City` when it has one. */
export default function Hero({ children }: { children: ReactNode }) {
  return (
    <div className={css.hero}>
      <div className={css.copy}>{children}</div>
    </div>
  );
}
